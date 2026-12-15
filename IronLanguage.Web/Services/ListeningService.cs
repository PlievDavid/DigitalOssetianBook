using System.Text.Json;
using System.Text.Json.Serialization;
using IronLanguage.Db;

namespace IronLanguage.Web.Services;

public sealed record ListeningCard(Guid Id, string Question, string? AudioPath, string[] Options, [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)] bool Multiple = false, IllustrationMedia[]? Illustrations = null);
public sealed record ListeningAnswerResult(bool Correct, int CorrectOption, string CorrectAnswer, string Transcript, string Explanation, bool AlreadySubmitted, [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int[]? CorrectOptions = null);

// Аудирование: одна запись, вопрос и варианты ответа. Правильный вариант хранится в снимке попытки,
// поэтому публикация новой версии не меняет условия уже начатого задания.
public sealed class ListeningService(ICatalogRepository catalog, IProgressRepository progress, GuestLearningStore guests)
{
    public const int MinimumOptions = 2;
    public const int MaximumOptions = 8;
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public async Task<(ListeningCard Card, ExerciseAttempt Attempt)?> Start(Guid? userId, Guid exerciseId, CancellationToken ct, string kind = "listening")
    {
        var exercise = await catalog.Exercise(exerciseId, ct: ct);
        if (exercise is null || CreateSnapshot(exercise, userId ?? Guid.Empty, kind) is not { } initial) return null;

        ExerciseAttempt? attempt = null;
        if (userId is Guid id)
        {
            attempt = await progress.ActiveAttempt(id, exerciseId, ct);
            if (attempt is null)
            {
                attempt = initial;
                await progress.CreateAttempt(attempt, ct);
            }
        }
        if (attempt is null || !MatchesKind(kind, attempt.AudioPath)) return null;
        if (!IsValidOptions(ParseOptions(attempt.OptionsJson), attempt.CorrectOption)) return null;
        return (Card(attempt), attempt);
    }

    public async Task<(ListeningCard Card, ExerciseAttempt Attempt)?> StartGuest(Guid owner, Guid exerciseId, CancellationToken ct, string kind = "listening")
    {
        var exercise = await catalog.Exercise(exerciseId, ct: ct);
        if (exercise is null || CreateSnapshot(exercise, Guid.Empty, kind) is not { } attempt) return null;
        var card = Card(attempt);
        guests.Add(owner, attempt.Id, attempt);
        return (card, attempt);
    }

    public Task<ListeningAnswerResult?> Answer(Guid userId, Guid attemptId, int optionIndex, CancellationToken ct, string kind = "listening") =>
        Answer(userId, attemptId, [optionIndex], ct, kind);

    public async Task<ListeningAnswerResult?> Answer(Guid userId, Guid attemptId, int[] indices, CancellationToken ct, string kind = "listening")
    {
        var attempt = await progress.Attempt(userId, attemptId, ct);
        if (attempt?.LessonRunId is not null) return null;
        if (attempt is null || !MatchesKind(kind, attempt.AudioPath)) return null;
        return await Complete(attempt, indices, ct);
    }

    public Task<ListeningAnswerResult?> AnswerGuest(Guid owner, Guid attemptId, int optionIndex, CancellationToken ct, string kind = "listening") =>
        AnswerGuest(owner, attemptId, [optionIndex], ct, kind);

    public async Task<ListeningAnswerResult?> AnswerGuest(Guid owner, Guid attemptId, int[] indices, CancellationToken ct, string kind = "listening")
    {
        var entry = guests.Find<ExerciseAttempt>(owner, attemptId);
        if (entry is null) return null;
        await entry.Gate.WaitAsync(ct);
        try
        {
            var attempt = entry.Value;
            if (attempt.LessonRunId is not null || !MatchesKind(kind, attempt.AudioPath)) return null;
            var options = ParseOptions(attempt.OptionsJson);
            if (!IsValidOptions(options, attempt.CorrectOption)) return null;
            var result = Result(attempt, true);
            if (result is not null) return result;
            ValidateIndices(indices, options.Length, CorrectIndices(attempt).Length > 1);
            attempt.SubmittedAnswer = string.Join("; ", indices.Order().Select(i => options[i]));
            attempt.Correct = MatchesAnswer(attempt, indices);
            attempt.CompletedAt = DateTimeOffset.UtcNow;
            guests.Completed(entry);
            return Result(attempt);
        }
        finally { entry.Gate.Release(); }
    }

    private async Task<ListeningAnswerResult?> Complete(ExerciseAttempt attempt, int[] indices, CancellationToken ct)
    {
        var options = ParseOptions(attempt.OptionsJson);
        if (!IsValidOptions(options, attempt.CorrectOption)) return null;
        var completed = Result(attempt, true);
        if (completed is not null) return completed;
        ValidateIndices(indices, options.Length, CorrectIndices(attempt).Length > 1);
        var saved = await progress.CompleteAttempt(attempt.UserId, attempt.Id, string.Join("; ", indices.Order().Select(i => options[i])), MatchesAnswer(attempt, indices), ct);
        if (!saved)
        {
            var latest = await progress.Attempt(attempt.UserId, attempt.Id, ct);
            return latest is null ? null : Result(latest, true) ?? Result(attempt, true);
        }
        attempt.SubmittedAnswer = string.Join("; ", indices.Order().Select(i => options[i]));
        attempt.Correct = MatchesAnswer(attempt, indices);
        attempt.CompletedAt = DateTimeOffset.UtcNow;
        return Result(attempt);
    }

    internal static ListeningAnswerResult? Result(ExerciseAttempt attempt, bool alreadySubmitted = false)
    {
        if (attempt.CompletedAt is null || attempt.Correct is null) return null;
        var options = ParseOptions(attempt.OptionsJson);
        if (!IsValidOptions(options, attempt.CorrectOption)) return null;
        var correct = CorrectIndices(attempt);
        return new ListeningAnswerResult(attempt.Correct.Value, attempt.CorrectOption, string.Join("; ", correct.Select(i => options[i])),
            attempt.Transcript, attempt.Explanation, alreadySubmitted, correct.Length > 1 ? correct : null);
    }

    internal static ListeningCard Card(ExerciseAttempt attempt) =>
        new(attempt.ExerciseId, attempt.RussianPrompt, attempt.AudioPath, ParseOptions(attempt.OptionsJson), CorrectIndices(attempt).Length > 1, IllustrationMedia.Parse(attempt.IllustrationsJson));

    public static ExerciseAttempt? CreateSnapshot(Exercise exercise, Guid userId, string kind = "listening")
    {
        if (exercise.Kind != kind || !MatchesKind(kind, exercise.AudioPath) || !IsValidOptions(ParseOptions(exercise.OptionsJson), exercise.CorrectOption))
            return null;
        var attempt = Snapshot(exercise);
        var correct = CorrectIndices(attempt);
        if (correct.Any(i => i < 0 || i >= ParseOptions(attempt.OptionsJson).Length) || correct.Distinct().Count() != correct.Length) return null;
        attempt.UserId = userId;
        return attempt;
    }

    private static ExerciseAttempt Snapshot(Exercise exercise)
    {
        var options = ParseOptions(exercise.OptionsJson);
        return new ExerciseAttempt
        {
            ExerciseId = exercise.Id, ExerciseVersion = exercise.Version,
            RussianPrompt = exercise.RussianPrompt, AudioPath = exercise.AudioPath,
            IllustrationsJson = exercise.IllustrationsJson,
            AlternativesJson = exercise.Kind == "choice" ? exercise.AlternativesJson : "[]",
            OptionsJson = exercise.OptionsJson, CorrectOption = exercise.CorrectOption, Transcript = exercise.Transcript,
            Explanation = exercise.Explanation, ExpectedAnswer = options[exercise.CorrectOption]
        };
    }

    private static bool MatchesKind(string kind, string? audioPath) => kind switch
    {
        "listening" => !string.IsNullOrWhiteSpace(audioPath),
        "choice" => audioPath is null,
        _ => false
    };

    private static string[] ParseOptions(string json) => JsonSerializer.Deserialize<string[]>(json, JsonOptions) ?? [];

    // Проверяем и снимок: редактор уже запрещает повторы, но битые данные не должны давать неоднозначный ответ.
    internal static bool IsValidOptions(string[] options, int correctOption) =>
        options.Length is >= MinimumOptions and <= MaximumOptions
        && correctOption >= 0 && correctOption < options.Length
        && options.All(x => !string.IsNullOrWhiteSpace(x))
        && options.Select(LearningService.Normalize).Distinct().Count() == options.Length;

    internal static int[] CorrectIndices(ExerciseAttempt attempt)
    {
        if (attempt.AudioPath is not null) return [attempt.CorrectOption];
        var correct = JsonSerializer.Deserialize<int[]>(attempt.AlternativesJson) ?? [];
        return correct.Length > 0 ? correct.Order().ToArray() : [attempt.CorrectOption];
    }

    internal static bool MatchesAnswer(ExerciseAttempt attempt, int[] indices) =>
        indices.Order().SequenceEqual(CorrectIndices(attempt));

    internal static void ValidateIndices(int[] indices, int length, bool multiple)
    {
        if (indices.Length == 0 || !multiple && indices.Length != 1 || indices.Distinct().Count() != indices.Length ||
            indices.Any(index => index < 0 || index >= length))
            throw new ArgumentException(multiple ? "Отметьте варианты ответа." : "Выберите один из вариантов ответа.");
    }
}
