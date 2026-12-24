using IronLanguage.Db;
using IronLanguage.Web.Services;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.FileProviders;

sealed class MemoryCatalog : ICatalogRepository
{
    public Task<CatalogResults> FindExercises(string query, string? dialect, int page, CancellationToken ct) => throw new NotSupportedException();
    public Task<Dictionary<string, int>> ExerciseCounts(CancellationToken ct = default) => throw new NotSupportedException();
    public Task<Dictionary<(string Kind, Guid Id), ExerciseAttribution>> ExerciseAttributions(Guid[] ids, CancellationToken ct = default) =>
        Task.FromResult(new Dictionary<(string Kind, Guid Id), ExerciseAttribution>());
    public List<Exercise> ExercisesList = [];
    public Task<List<Exercise>> Exercises(string? kind = null, CancellationToken ct = default) =>
        Task.FromResult(ExercisesList.Where(x => x.Published && (kind == null || x.Kind == kind)).ToList());
    public Task<Exercise?> Exercise(Guid id, bool includeDraft = false, CancellationToken ct = default) =>
        Task.FromResult(ExercisesList.FirstOrDefault(x => x.Id == id && (x.Published || includeDraft)));
    public Task<List<WordEntry>> Words(CancellationToken ct = default) => Task.FromResult(new List<WordEntry>());
    public Task<WordEntry?> Word(Guid id, CancellationToken ct = default) => Task.FromResult<WordEntry?>(null);
    public Task<string[]> WordTranslations(Guid id, CancellationToken ct = default) => Task.FromResult(Array.Empty<string>());
    public Task<List<WordEntry>> WordsByIds(Guid[] ids, CancellationToken ct = default) => Task.FromResult(new List<WordEntry>());
    public Task<List<Grammar>> Grammars(CancellationToken ct = default) => Task.FromResult(new List<Grammar>());
    public Task<Grammar?> Grammar(Guid id, CancellationToken ct = default) => Task.FromResult<Grammar?>(null);
    public Task<List<Book>> Books(CancellationToken ct = default) => Task.FromResult(new List<Book>());
    public Task<Book?> Book(Guid id, CancellationToken ct = default) => Task.FromResult<Book?>(null);
    public Task<List<Dialogue>> Dialogues(CancellationToken ct = default) => Task.FromResult(new List<Dialogue>());
    public Task<Dialogue?> Dialogue(Guid id, CancellationToken ct = default) => Task.FromResult<Dialogue?>(null);
    public Task<List<Matching>> Matchings(CancellationToken ct = default) => Task.FromResult(new List<Matching>());
    public Task<Matching?> Matching(Guid id, CancellationToken ct = default) => Task.FromResult<Matching?>(null);
    public Task<List<PictureMatching>> Pictures(CancellationToken ct = default) => Task.FromResult(new List<PictureMatching>());
    public Task<PictureMatching?> Picture(Guid id, CancellationToken ct = default) => Task.FromResult<PictureMatching?>(null);
    public Task<List<Grouping>> Groupings(CancellationToken ct = default) => Task.FromResult(new List<Grouping>());
    public Task<Grouping?> Grouping(Guid id, CancellationToken ct = default) => Task.FromResult<Grouping?>(null);
    public Task<List<Exercise>> DraftExercises(CancellationToken ct = default) => Task.FromResult(ExercisesList.Where(x => !x.Published).ToList());
    public Task<List<Book>> DraftBooks(CancellationToken ct = default) => Task.FromResult(new List<Book>());
    public Task<List<WordEntry>> DraftWords(CancellationToken ct = default) => Task.FromResult(new List<WordEntry>());
    public Task AddExercise(Exercise exercise, CancellationToken ct = default, Guid? owner = null) { ExercisesList.Add(exercise); return Task.CompletedTask; }
    public Task AddBook(Book book, CancellationToken ct = default) => Task.CompletedTask;
    public Task<bool> AddChapter(BookChapter chapter, CancellationToken ct = default) => Task.FromResult(false);
    public Task AddWord(WordEntry word, CancellationToken ct = default) => Task.CompletedTask;
    public Task<bool> PublishExercise(Guid id, CancellationToken ct = default)
    {
        var exercise = ExercisesList.FirstOrDefault(x => x.Id == id);
        if (exercise is null || exercise.Published) return Task.FromResult(false);
        exercise.Published = true;
        return Task.FromResult(true);
    }
    public Task<bool> PublishBook(Guid id, CancellationToken ct = default) => Task.FromResult(false);
    public Task<bool> PublishWord(Guid id, CancellationToken ct = default) => Task.FromResult(false);
    public void Add(Exercise e) => ExercisesList.Add(e);
}

sealed class MemoryProgress : IProgressRepository
{
    public int CreateCalls;
    public int CompleteCalls;
    public Dictionary<Guid, ExerciseAttempt> Attempts = [];
    public Task<ExerciseAttempt?> ActiveAttempt(Guid userId, Guid exerciseId, CancellationToken ct = default) =>
        Task.FromResult(Attempts.Values.Where(x => x.UserId == userId && x.ExerciseId == exerciseId && x.CompletedAt == null).OrderByDescending(x => x.StartedAt).FirstOrDefault());
    public Task<ExerciseAttempt?> Attempt(Guid userId, Guid attemptId, CancellationToken ct = default) =>
        Task.FromResult(Attempts.TryGetValue(attemptId, out var a) && a.UserId == userId ? a : null);
    public Task CreateAttempt(ExerciseAttempt attempt, CancellationToken ct = default)
    {
        CreateCalls++;
        Attempts[attempt.Id] = attempt;
        return Task.CompletedTask;
    }
    public Task<bool> SaveDraft(Guid userId, Guid attemptId, string indicesJson, CancellationToken ct = default)
    {
        if (!Attempts.TryGetValue(attemptId, out var a) || a.UserId != userId || a.CompletedAt != null) return Task.FromResult(false);
        a.DraftIndicesJson = indicesJson;
        return Task.FromResult(true);
    }
    public Task<bool> CompleteAttempt(Guid userId, Guid attemptId, string answer, bool correct, CancellationToken ct = default, string? submittedIndicesJson = null)
    {
        if (!Attempts.TryGetValue(attemptId, out var a) || a.UserId != userId || a.CompletedAt != null) return Task.FromResult(false);
        CompleteCalls++;
        a.SubmittedAnswer = answer;
        a.Correct = correct;
        a.DraftIndicesJson = submittedIndicesJson ?? a.DraftIndicesJson;
        a.CompletedAt = DateTimeOffset.UtcNow;
        return Task.FromResult(true);
    }
    public Task<List<SavedWord>> SavedWords(Guid userId, CancellationToken ct = default) => Task.FromResult(new List<SavedWord>());
    public Task<bool> AddWord(Guid userId, Guid wordId, CancellationToken ct = default) => Task.FromResult(true);
    public Task<bool> RemoveWord(Guid userId, Guid wordId, CancellationToken ct = default) => Task.FromResult(true);
    public Task<bool> ReviewWord(Guid userId, Guid wordId, bool correct, CancellationToken ct = default) => Task.FromResult(true);
    public Task<ReadingPosition?> ReadingPosition(Guid userId, Guid bookId, CancellationToken ct = default) => Task.FromResult<ReadingPosition?>(null);
    public Task SaveReadingPosition(Guid userId, Guid bookId, Guid chapterId, int tokenIndex, CancellationToken ct = default) => Task.CompletedTask;
    public Task<List<DailyActivity>> Activities(Guid userId, CancellationToken ct = default) => Task.FromResult(new List<DailyActivity>());
    public Task<List<Achievement>> Achievements(Guid userId, CancellationToken ct = default) => Task.FromResult(new List<Achievement>());
    public Task<DialogueSession?> ActiveSession(Guid userId, Guid dialogueId, CancellationToken ct = default) => Task.FromResult<DialogueSession?>(null);
    public Task<DialogueSession?> Session(Guid userId, Guid sessionId, CancellationToken ct = default) => Task.FromResult<DialogueSession?>(null);
    public Task CreateSession(DialogueSession session, CancellationToken ct = default) => Task.CompletedTask;
    public Task<bool> SaveSessionState(Guid userId, Guid sessionId, int expectedRevision, string stateJson, int attempts, int errors, int hints, int turnsCompleted, CancellationToken ct = default) => Task.FromResult(true);
    public Task<bool> CompleteSession(Guid userId, Guid sessionId, int expectedRevision, CancellationToken ct = default) => Task.FromResult(true);
    public Task<List<DialogueSession>> SessionHistory(Guid userId, CancellationToken ct = default) => Task.FromResult(new List<DialogueSession>());
}

sealed class TestEnvironment
{
    public MemoryCatalog Catalog { get; } = new();
    public MemoryProgress Progress { get; } = new();
    public GuestLearningStore Guests { get; } = new();
}
