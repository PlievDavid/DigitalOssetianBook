using System.Text.Json;
using IronLanguage.Db;

namespace IronLanguage.Web.Services;

public sealed record ListeningCard(Guid Id, string Question, string? AudioPath, string[] Options, IllustrationMedia[]? Illustrations = null);
public sealed record ListeningAnswerResult(bool Correct, int CorrectOption, string CorrectAnswer, string Transcript, string Explanation, bool AlreadySubmitted);

// Аудирование: одна запись, вопрос и варианты ответа. Правильный вариант хранится в снимке попытки,
// поэтому публикация новой версии не меняет условия уже начатого задания.
public sealed class ListeningService(ICatalogRepository catalog, IProgressRepository progress, GuestLearningStore guests)
{
    public const int MinimumOptions = 2;
    public const int MaximumOptions = 8;
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public async Task<(ListeningCard Card, ExerciseAttempt Attempt)?> Start(Guid? userId, Guid exerciseId, CancellationToken ct)
    {
        var exercise = await catalog.Exercise(exerciseId, ct: ct);
        if (exercise is null || CreateSnapshot(exercise, userId ?? Guid.Empty) is not { } initial) return null;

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
        if (attempt is null) return null;
        if (!IsValidOptions(ParseOptions(attempt.OptionsJson), attempt.CorrectOption)) return null;
        return (Card(attempt), attempt);
    }

    public async Task<(ListeningCard Card, ExerciseAttempt Attempt)?> StartGuest(Guid owner, Guid exerciseId, CancellationToken ct)
    {
        var exercise = await catalog.Exercise(exerciseId, ct: ct);
        if (exercise is null || CreateSnapshot(exercise, Guid.Empty) is not { } attempt) return null;
        var card = Card(attempt);
        guests.Add(owner, attempt.Id, attempt);
        return (card, attempt);
    }

    public async Task<ListeningAnswerResult?> Answer(Guid userId, Guid attemptId, int optionIndex, CancellationToken ct)
    {
        var attempt = await progress.Attempt(userId, attemptId, ct);
        if (attempt?.LessonRunId is not null) return null;
        if (attempt is null) return null;
        return await Complete(attempt, optionIndex, ct);
    }

    public async Task<ListeningAnswerResult?> AnswerGuest(Guid owner, Guid attemptId, int optionIndex, CancellationToken ct)
    {
        var entry = guests.Find<ExerciseAttempt>(owner, attemptId);
        if (entry is null) return null;
        await entry.Gate.WaitAsync(ct);
        try
        {
            var attempt = entry.Value;
            if (attempt.LessonRunId is not null) return null;
            var options = ParseOptions(attempt.OptionsJson);
            if (!IsValidOptions(options, attempt.CorrectOption)) return null;
            var result = Result(attempt, true);
            if (result is not null) return result;
            ValidateIndex(optionIndex, options.Length);
            attempt.SubmittedAnswer = options[optionIndex];
            attempt.Correct = optionIndex == attempt.CorrectOption;
            attempt.CompletedAt = DateTimeOffset.UtcNow;
            guests.Completed(entry);
            return Result(attempt);
        }
        finally { entry.Gate.Release(); }
    }

    private async Task<ListeningAnswerResult?> Complete(ExerciseAttempt attempt, int optionIndex, CancellationToken ct)
    {
        var options = ParseOptions(attempt.OptionsJson);
        if (!IsValidOptions(options, attempt.CorrectOption)) return null;
        var completed = Result(attempt, true);
        if (completed is not null) return completed;
        ValidateIndex(optionIndex, options.Length);
        var saved = await progress.CompleteAttempt(attempt.UserId, attempt.Id, options[optionIndex], optionIndex == attempt.CorrectOption, ct);
        if (!saved)
        {
            var latest = await progress.Attempt(attempt.UserId, attempt.Id, ct);
            return latest is null ? null : Result(latest, true) ?? Result(attempt, true);
        }
        attempt.SubmittedAnswer = options[optionIndex];
        attempt.Correct = optionIndex == attempt.CorrectOption;
        attempt.CompletedAt = DateTimeOffset.UtcNow;
        return Result(attempt);
    }

    internal static ListeningAnswerResult? Result(ExerciseAttempt attempt, bool alreadySubmitted = false)
    {
        if (attempt.CompletedAt is null || attempt.Correct is null) return null;
        var options = ParseOptions(attempt.OptionsJson);
        if (!IsValidOptions(options, attempt.CorrectOption)) return null;
        return new ListeningAnswerResult(attempt.Correct.Value, attempt.CorrectOption, options[attempt.CorrectOption],
            attempt.Transcript, attempt.Explanation, alreadySubmitted);
    }

    internal static ListeningCard Card(ExerciseAttempt attempt) =>
        new(attempt.ExerciseId, attempt.RussianPrompt, attempt.AudioPath, ParseOptions(attempt.OptionsJson), IllustrationMedia.Parse(attempt.IllustrationsJson));

    public static ExerciseAttempt? CreateSnapshot(Exercise exercise, Guid userId)
    {
        if (!IsListening(exercise) || !IsValidOptions(ParseOptions(exercise.OptionsJson), exercise.CorrectOption))
            return null;
        var attempt = Snapshot(exercise);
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
            OptionsJson = exercise.OptionsJson, CorrectOption = exercise.CorrectOption, Transcript = exercise.Transcript,
            Explanation = exercise.Explanation, ExpectedAnswer = options[exercise.CorrectOption]
        };
    }

    private static bool IsListening(Exercise exercise) => exercise.Kind == "listening" && !string.IsNullOrWhiteSpace(exercise.AudioPath);

    private static string[] ParseOptions(string json) => JsonSerializer.Deserialize<string[]>(json, JsonOptions) ?? [];

    // Проверяем и снимок: редактор уже запрещает повторы, но битые данные не должны давать неоднозначный ответ.
    internal static bool IsValidOptions(string[] options, int correctOption) =>
        options.Length is >= MinimumOptions and <= MaximumOptions
        && correctOption >= 0 && correctOption < options.Length
        && options.All(x => !string.IsNullOrWhiteSpace(x))
        && options.Select(LearningService.Normalize).Distinct().Count() == options.Length;

    private static void ValidateIndex(int optionIndex, int length)
    {
        if (optionIndex < 0 || optionIndex >= length) throw new ArgumentException("Выберите один из вариантов ответа.");
    }
}
