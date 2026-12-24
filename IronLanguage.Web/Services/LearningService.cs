using System.Text.Json;
using IronLanguage.Db;

namespace IronLanguage.Web.Services;

public sealed record ExerciseWord(Guid Id, string Ossetian, string Russian);
public sealed record ExerciseCard(Guid Id, string Kind, string RussianPrompt, string? AudioPath, string[] Tokens, ExerciseWord[] Words, string[][] Steps, IllustrationMedia[]? Illustrations = null);
public sealed record AnswerResult(bool Correct, string ExpectedAnswer, string Explanation, bool AlreadySubmitted);
public sealed record ProgressSummary(int Points, int Streak, string[] Achievements);

public sealed class LearningService(ICatalogRepository catalog, IProgressRepository progress, GuestLearningStore guests)
{
    public static ExerciseAttempt CreateSnapshot(Exercise exercise, Guid userId) => new()
    {
        UserId = userId, ExerciseId = exercise.Id, ExerciseVersion = exercise.Version,
        ExpectedAnswer = exercise.OssetianAnswer, AlternativesJson = exercise.AlternativesJson,
        TokensJson = AttemptTokens(exercise), DistractorsJson = exercise.DistractorsJson, WordIdsJson = exercise.WordIdsJson,
        RussianPrompt = exercise.RussianPrompt, Explanation = exercise.Explanation, AudioPath = exercise.AudioPath,
        IllustrationsJson = exercise.IllustrationsJson
    };

    public Task<ExerciseCard> SnapshotCard(string kind, ExerciseAttempt attempt, CancellationToken ct, string? tokensJson = null) =>
        Card(new Exercise { Id = attempt.ExerciseId, Kind = kind }, attempt, ct, tokensJson);

    private static string AttemptTokens(Exercise exercise)
    {
        if (exercise.Kind != "translation") return exercise.TokensJson;

        var tokens = ParseTokens(exercise.TokensJson);
        Random.Shared.Shuffle(tokens);
        if (tokens.Length > 1 && Normalize(string.Join(' ', tokens)) == Normalize(exercise.OssetianAnswer))
        {
            var first = Normalize(tokens[0]);
            var other = Array.FindIndex(tokens, token => Normalize(token) != first);
            if (other > 0) (tokens[0], tokens[other]) = (tokens[other], tokens[0]);
        }
        return JsonSerializer.Serialize(tokens);
    }

    public static string[] ParseTokens(string json) => JsonSerializer.Deserialize<string[]>(json) ?? [];
    public static string Normalize(string value) => string.Join(' ', value.Trim().Split(' ', StringSplitOptions.RemoveEmptyEntries)).ToUpperInvariant();

    public async Task<(ExerciseCard Card, ExerciseAttempt? Attempt)?> Start(Guid? userId, Guid exerciseId, CancellationToken ct)
    {
        var exercise = await catalog.Exercise(exerciseId, ct: ct);
        if (exercise is null || exercise.Kind is not ("audio" or "video" or "translation")) return null;
        ExerciseAttempt? attempt = null;
        if (userId is Guid id)
        {
            attempt = await progress.ActiveAttempt(id, exerciseId, ct);
            if (attempt is null)
            {
                attempt = CreateSnapshot(exercise, id);
                await progress.CreateAttempt(attempt, ct);
            }
        }
        return (await Card(exercise, attempt, ct), attempt);
    }

    private async Task<ExerciseCard> Card(Exercise exercise, ExerciseAttempt? attempt, CancellationToken ct, string? tokensJson = null)
    {
        tokensJson ??= attempt?.TokensJson is { Length: > 2 } ? attempt.TokensJson : exercise.TokensJson;
        var wordIdsJson = attempt?.WordIdsJson ?? exercise.WordIdsJson;
        var wordIds = JsonSerializer.Deserialize<Guid[]>(wordIdsJson) ?? [];
        var words = new List<ExerciseWord>();
        foreach (var wordId in wordIds)
        {
            var word = await catalog.Word(wordId, ct);
            if (word is not null) words.Add(new ExerciseWord(word.Id, word.Ossetian, word.Russian));
        }
        var tokens = ParseTokens(tokensJson);
        var mediaPath = attempt is null ? exercise.AudioPath : attempt.AudioPath;
        if (exercise.Kind == "video")
            mediaPath = attempt is null ? null : $"/api/v1/attempts/{attempt.Id}/video";
        return new ExerciseCard(exercise.Id, exercise.Kind, attempt?.RussianPrompt is { Length: > 0 } ? attempt.RussianPrompt : exercise.RussianPrompt,
            mediaPath, tokens, words.ToArray(), BuildSteps(exercise, attempt, tokens),
            IllustrationMedia.Parse(attempt is null ? exercise.IllustrationsJson : attempt.IllustrationsJson));
    }

    // Для аудио- и видеопазлов: на каждый шаг — три варианта (правильное слово и два отвлекающих), порядок перемешивается.
    private static string[][] BuildSteps(Exercise exercise, ExerciseAttempt? attempt, string[] tokens)
    {
        if (exercise.Kind is not ("audio" or "video")) return [];
        var distractorsJson = attempt?.DistractorsJson is { Length: > 2 } ? attempt.DistractorsJson : exercise.DistractorsJson;
        var distractors = JsonSerializer.Deserialize<string[][]>(distractorsJson) ?? [];
        var steps = new string[tokens.Length][];
        for (var i = 0; i < tokens.Length; i++)
        {
            var options = new List<string> { tokens[i] };
            if (i < distractors.Length) options.AddRange(distractors[i] ?? []);
            for (var j = options.Count - 1; j > 0; j--)
            {
                var swap = Random.Shared.Next(j + 1);
                (options[j], options[swap]) = (options[swap], options[j]);
            }
            steps[i] = [.. options];
        }
        return steps;
    }

    public async Task<AnswerResult?> Answer(Guid userId, Guid attemptId, int[] tokenIndices, CancellationToken ct, bool withinLesson = false)
    {
        var attempt = await progress.Attempt(userId, attemptId, ct);
        if (attempt is null || !withinLesson && attempt.LessonRunId is not null) return null;
        if (attempt.CompletedAt is not null)
            return new AnswerResult(attempt.Correct ?? false, attempt.ExpectedAnswer, attempt.Explanation, true);
        var tokens = ParseTokens(attempt.TokensJson);
        ValidateAnswerIndices(attempt, tokenIndices, tokens.Length);
        var answer = string.Join(' ', tokenIndices.Select(i => tokens[i]));
        var correct = attempt.OptionsJson is { Length: > 2 } ? ListeningService.MatchesAnswer(attempt, tokenIndices) : IsCorrect(attempt, answer);
        var saved = await progress.CompleteAttempt(userId, attemptId, answer, correct, ct,
            attempt.OptionsJson is { Length: > 2 } ? JsonSerializer.Serialize(tokenIndices) : null);
        if (!saved)
        {
            var completed = await progress.Attempt(userId, attemptId, ct);
            return new AnswerResult(completed?.Correct ?? false, attempt.ExpectedAnswer, attempt.Explanation, true);
        }
        return new AnswerResult(correct, attempt.ExpectedAnswer, attempt.Explanation, false);
    }

    public async Task<(ExerciseCard Card, ExerciseAttempt Attempt)?> StartGuest(Guid owner, Guid exerciseId, CancellationToken ct)
    {
        var exercise = await catalog.Exercise(exerciseId, ct: ct);
        if (exercise is null || exercise.Kind is not ("audio" or "video" or "translation")) return null;
        var attempt = CreateSnapshot(exercise, Guid.Empty);
        var card = await Card(exercise, attempt, ct);
        guests.Add(owner, attempt.Id, attempt);
        return (card, attempt);
    }

    public async Task<AnswerResult?> AnswerGuest(Guid owner, Guid attemptId, int[] tokenIndices, CancellationToken ct, bool withinLesson = false)
    {
        var entry = guests.Find<ExerciseAttempt>(owner, attemptId);
        if (entry is null) return null;
        await entry.Gate.WaitAsync(ct);
        try
        {
            var attempt = entry.Value;
            if (!withinLesson && attempt.LessonRunId is not null) return null;
            if (attempt.CompletedAt is not null)
                return new AnswerResult(attempt.Correct ?? false, attempt.ExpectedAnswer, attempt.Explanation, true);
            var tokens = ParseTokens(attempt.TokensJson);
            ValidateAnswerIndices(attempt, tokenIndices, tokens.Length);
            var answer = string.Join(' ', tokenIndices.Select(i => tokens[i]));
            attempt.Correct = attempt.OptionsJson is { Length: > 2 } ? ListeningService.MatchesAnswer(attempt, tokenIndices) : IsCorrect(attempt, answer);
            attempt.SubmittedAnswer = answer;
            attempt.DraftIndicesJson = JsonSerializer.Serialize(tokenIndices);
            attempt.CompletedAt = DateTimeOffset.UtcNow;
            guests.Completed(entry);
            return new AnswerResult(attempt.Correct.Value, attempt.ExpectedAnswer, attempt.Explanation, false);
        }
        finally { entry.Gate.Release(); }
    }

    private static void ValidateAnswerIndices(ExerciseAttempt attempt, int[] indices, int length)
    {
        if (attempt.OptionsJson is { Length: > 2 })
            ListeningService.ValidateIndices(indices, length, ListeningService.CorrectIndices(attempt).Length > 1);
        else ValidateIndices(indices, length);
    }

    private static void ValidateIndices(int[] indices, int length)
    {
        if (indices.Length == 0 || indices.Length > length || indices.Distinct().Count() != indices.Length || indices.Any(i => i < 0 || i >= length))
            throw new ArgumentException("Неверный набор слов.");
    }

    private static bool IsCorrect(ExerciseAttempt attempt, string answer) =>
        Normalize(answer) == Normalize(attempt.ExpectedAnswer)
        || ParseTokens(attempt.AlternativesJson).Any(x => Normalize(x) == Normalize(answer));

    public async Task<bool?> SaveDraft(Guid userId, Guid attemptId, int[] tokenIndices, CancellationToken ct)
    {
        var attempt = await progress.Attempt(userId, attemptId, ct);
        if (attempt is null || attempt.LessonRunId is not null) return null;
        if (attempt.CompletedAt is not null) return false;
        var length = ParseTokens(attempt.TokensJson).Length;
        if (tokenIndices.Length > length || tokenIndices.Distinct().Count() != tokenIndices.Length || tokenIndices.Any(i => i < 0 || i >= length))
            throw new ArgumentException("Неверный набор слов.");
        return await progress.SaveDraft(userId, attemptId, JsonSerializer.Serialize(tokenIndices), ct);
    }

    public static bool IsWordAnswerCorrect(WordEntry word, string translation) =>
        IsWordAnswerCorrect([word.Russian], word.DictionarySenseId is not null, translation);

    public static bool IsWordAnswerCorrect(IReadOnlyList<string> expected, bool stripAccents, string translation)
    {
        var answer = stripAccents ? translation.Replace("\u0301", "") : translation;
        return expected.Any(value => Normalize(answer) == Normalize(stripAccents ? value.Replace("\u0301", "") : value));
    }

    public static ProgressSummary Summarize(List<DailyActivity> activities, List<Achievement> achievements)
    {
        var days = activities.Select(x => x.Day).ToHashSet();
        var cursor = DateOnly.FromDateTime(DateTime.UtcNow);
        if (!days.Contains(cursor)) cursor = cursor.AddDays(-1);
        var streak = 0;
        while (days.Contains(cursor)) { streak++; cursor = cursor.AddDays(-1); }
        return new ProgressSummary(activities.Sum(x => x.Points), streak, achievements.Where(x => x.Code is "first" or "streak-7" or "streak-30").Select(x => x.Code).ToArray());
    }
}
