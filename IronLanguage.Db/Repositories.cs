using Microsoft.EntityFrameworkCore;

namespace IronLanguage.Db;

public interface IAccountRepository
{
    Task<UserAccount?> FindByEmail(string email, CancellationToken ct = default);
    Task<UserAccount?> FindById(Guid id, CancellationToken ct = default);
    Task<bool> CanEdit(Guid id, CancellationToken ct = default);
    Task<UserAccount?> FirstEditor(CancellationToken ct = default);
    Task<bool> SaveAvatar(Guid id, string avatarJson, CancellationToken ct = default);
    Task<bool> SavePublicName(Guid id, string? name, CancellationToken ct = default);
}

public sealed class EfAccountRepository(AdamDbContext db) : IAccountRepository
{
    public Task<bool> SavePublicName(Guid id, string? name, CancellationToken ct = default) => SaveName(id, name, ct);

    private async Task<bool> SaveName(Guid id, string? name, CancellationToken ct) =>
        await db.Users.Where(x => x.Id == id).ExecuteUpdateAsync(x => x.SetProperty(p => p.PublicName, name), ct) == 1;

    public async Task<bool> SaveAvatar(Guid id, string avatarJson, CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(avatarJson);
        if (avatarJson.Length > 2048) throw new ArgumentException("Настройки аватара длиннее 2048 символов.", nameof(avatarJson));
        return await db.Users.Where(x => x.Id == id).ExecuteUpdateAsync(x => x.SetProperty(p => p.AvatarJson, avatarJson), ct) == 1;
    }

    public Task<UserAccount?> FindByEmail(string email, CancellationToken ct = default) =>
        db.Users.AsNoTracking().SingleOrDefaultAsync(x => x.Email == email, ct);

    public Task<UserAccount?> FindById(Guid id, CancellationToken ct = default) =>
        db.Users.AsNoTracking().SingleOrDefaultAsync(x => x.Id == id, ct);

    public Task<bool> CanEdit(Guid id, CancellationToken ct = default) => db.UserRoles.AnyAsync(ur => ur.UserId == id && db.Roles.Any(r => r.Id == ur.RoleId && (r.Name == "Editor" || r.Name == "Admin")), ct);

    public Task<UserAccount?> FirstEditor(CancellationToken ct = default) =>
        db.Users.AsNoTracking().Where(x => db.UserRoles.Any(ur => ur.UserId == x.Id && db.Roles.Any(r => r.Id == ur.RoleId && (r.Name == "Editor" || r.Name == "Admin")))).OrderBy(x => x.CreatedAt).FirstOrDefaultAsync(ct);

}

public readonly record struct ExerciseAttribution(string? Author, string? Dialect);

public sealed record CatalogResult(Guid Id, string Kind, string Title, string? Detail, string? Author, string? Dialect);
public sealed record CatalogResults(CatalogResult[] Items, bool HasMore);

public interface ICatalogRepository
{
    Task<Dictionary<string, int>> ExerciseCounts(CancellationToken ct = default);
    Task<CatalogResults> FindExercises(string query, string? dialect, int page, CancellationToken ct);
    Task<Dictionary<(string Kind, Guid Id), ExerciseAttribution>> ExerciseAttributions(Guid[] ids, CancellationToken ct = default);
    Task<List<Exercise>> Exercises(string? kind = null, CancellationToken ct = default);
    Task<Exercise?> Exercise(Guid id, bool includeDraft = false, CancellationToken ct = default);
    Task<List<WordEntry>> Words(CancellationToken ct = default);
    Task<WordEntry?> Word(Guid id, CancellationToken ct = default);
    // All confirmed translations for the same Ossetian spelling, used to accept every meaning of a word.
    Task<string[]> WordTranslations(Guid id, CancellationToken ct = default);
    Task<List<WordEntry>> WordsByIds(Guid[] ids, CancellationToken ct = default);
    Task<List<Book>> Books(CancellationToken ct = default);
    Task<Book?> Book(Guid id, CancellationToken ct = default);
    Task<List<Dialogue>> Dialogues(CancellationToken ct = default);
    Task<Dialogue?> Dialogue(Guid id, CancellationToken ct = default);
    Task<List<Matching>> Matchings(CancellationToken ct = default);
    Task<Matching?> Matching(Guid id, CancellationToken ct = default);
    Task<List<PictureMatching>> Pictures(CancellationToken ct = default);
    Task<PictureMatching?> Picture(Guid id, CancellationToken ct = default);
    Task<List<Grammar>> Grammars(CancellationToken ct = default);
    Task<Grammar?> Grammar(Guid id, CancellationToken ct = default);
    Task<List<Grouping>> Groupings(CancellationToken ct = default);
    Task<Grouping?> Grouping(Guid id, CancellationToken ct = default);
    Task<List<Exercise>> DraftExercises(CancellationToken ct = default);
    Task<List<Book>> DraftBooks(CancellationToken ct = default);
    Task<List<WordEntry>> DraftWords(CancellationToken ct = default);
    Task AddExercise(Exercise exercise, CancellationToken ct = default, Guid? owner = null);
    Task AddBook(Book book, CancellationToken ct = default);
    Task<bool> AddChapter(BookChapter chapter, CancellationToken ct = default);
    Task AddWord(WordEntry word, CancellationToken ct = default);
    Task<bool> PublishExercise(Guid id, CancellationToken ct = default);
    Task<bool> PublishBook(Guid id, CancellationToken ct = default);
    Task<bool> PublishWord(Guid id, CancellationToken ct = default);
}

public sealed class EfCatalogRepository(AdamDbContext db) : ICatalogRepository
{
    public async Task<Dictionary<(string Kind, Guid Id), ExerciseAttribution>> ExerciseAttributions(Guid[] ids, CancellationToken ct = default)
    {
        if (ids.Length == 0) return [];
        var rows = await (from access in db.CourseMaterialAccesses.AsNoTracking()
                          join author in db.Users.AsNoTracking() on access.OwnerId equals (Guid?)author.Id into authors
                          from author in authors.DefaultIfEmpty()
                          where ids.Contains(access.MaterialId)
                          select new { access.Kind, access.MaterialId, access.Dialect, author.PublicName }).ToListAsync(ct);
        return rows.ToDictionary(x => (x.Kind, x.MaterialId), x => new ExerciseAttribution(
            string.IsNullOrWhiteSpace(x.PublicName) ? null : x.PublicName.Trim(), x.Dialect));
    }

    public Task<Dictionary<string, int>> ExerciseCounts(CancellationToken ct = default) =>
        CatalogExercises.Select(x => x.Kind)
            .Concat(CatalogDialogues.Select(x => "dialogue"))
            .Concat(CatalogMatchings.Select(x => "matching"))
            .Concat(CatalogPictures.Select(x => "picture"))
            .Concat(CatalogGrammars.Select(x => "grammar"))
            .Concat(CatalogGroupings.Select(x => "grouping"))
            .GroupBy(kind => kind)
            .Select(group => new { Kind = group.Key, Count = group.Count() })
            .ToDictionaryAsync(x => x.Kind, x => x.Count, ct);

    public async Task<CatalogResults> FindExercises(string query, string? dialect, int page, CancellationToken ct)
    {
        // Share each player's visibility predicate. Do not use the author library: shared and
        // publicly listed are different permissions, and its previews contain answer keys.
        var catalog = CatalogExercises
            .Where(x => x.Kind == "translation" || x.Kind == "audio" || x.Kind == "video" || x.Kind == "choice" || x.Kind == "listening")
            .Select(x => new { x.Id, x.Kind, Title = x.RussianPrompt, Script = (string?)null, Dialect = (string?)null })
            .Concat(CatalogDialogues.Select(x => new { x.Id, Kind = "dialogue", x.Title, Script = (string?)x.ScriptJson, Dialect = (string?)x.Dialect }))
            .Concat(CatalogGroupings.Select(x => new { x.Id, Kind = "grouping", x.Title, Script = (string?)x.ScriptJson, Dialect = (string?)null }))
            .Concat(CatalogMatchings.Select(x => new { x.Id, Kind = "matching", x.Title, Script = (string?)x.ScriptJson, Dialect = (string?)null }))
            .Concat(CatalogGrammars.Select(x => new { x.Id, Kind = "grammar", x.Title, Script = (string?)x.ScriptJson, Dialect = (string?)null }))
            .Concat(CatalogPictures.Select(x => new { x.Id, Kind = "picture", x.Title, Script = (string?)x.ScriptJson, Dialect = (string?)null }));
        var candidates = from item in catalog
                         join meta in db.CourseMaterialAccesses on new { item.Kind, MaterialId = item.Id }
                             equals new { meta.Kind, meta.MaterialId } into metadata
                         from meta in metadata.DefaultIfEmpty()
                         join author in db.Users on meta.OwnerId equals (Guid?)author.Id into authors
                         from author in authors.DefaultIfEmpty()
                         select new { item.Id, item.Kind, item.Title, item.Script, Author = author.PublicName,
                             Dialect = item.Kind == "dialogue" ? item.Dialect : meta.Dialect };
        if (dialect == "none") candidates = candidates.Where(x => x.Dialect == null || x.Dialect == "");
        else if (!string.IsNullOrEmpty(dialect)) candidates = candidates.Where(x => x.Dialect == dialect);

        var term = ExerciseSearch.Normalize(query).TrimStart('№', '#').TrimStart();
        if (Guid.TryParseExact(term, "D", out var id))
        {
            candidates = candidates.Where(x => x.Id == id);
            term = "";
        }
        else if (term.Length == 8 && term.All(char.IsAsciiHexDigit))
        {
            var prefix = term;
            candidates = candidates.Where(x => x.Id.ToString().StartsWith(prefix));
            term = "";
        }

        const int size = 12;
        var skip = (page - 1) * size;
        var hits = new List<CatalogResult>(size);
        // Only the visible, allowlisted hint may match. Never search raw script JSON.
        var ordered = candidates.OrderBy(x => x.Title).ThenBy(x => x.Kind).ThenBy(x => x.Id);
        await foreach (var item in ordered.AsAsyncEnumerable().WithCancellation(ct))
        {
            var detail = ExerciseHeading.Read(item.Kind, item.Script).Detail;
            if (!ExerciseSearch.Matches(term, item.Title, item.Author, detail)) continue;
            if (skip > 0) { skip--; continue; }
            if (hits.Count == size) return new([.. hits], true);
            hits.Add(new(item.Id, item.Kind, item.Title, detail, item.Author?.Trim(), item.Dialect));
        }
        return new([.. hits], false);
    }

    private IQueryable<Exercise> CatalogExercises => db.Exercises.AsNoTracking()
        .Where(x => x.Published && !x.Archived && !db.CourseMaterialAccesses.Any(a => a.Kind == x.Kind && a.MaterialId == x.Id && (!a.InCatalog || a.Blocked)));

    public Task<List<Exercise>> Exercises(string? kind = null, CancellationToken ct = default) =>
        CatalogExercises.Where(x => kind == null || x.Kind == kind).OrderBy(x => x.RussianPrompt).ThenBy(x => x.Id).ToListAsync(ct);
    public Task<Exercise?> Exercise(Guid id, bool includeDraft = false, CancellationToken ct = default) =>
        (includeDraft ? db.Exercises.AsNoTracking() : CatalogExercises).SingleOrDefaultAsync(x => x.Id == id, ct);
    public Task<List<WordEntry>> Words(CancellationToken ct = default) =>
        db.Words.AsNoTracking().Where(x => x.Published && !x.Archived && x.DictionarySenseId == null).OrderBy(x => x.Ossetian).ToListAsync(ct);
    public Task<WordEntry?> Word(Guid id, CancellationToken ct = default) =>
        db.Words.AsNoTracking().SingleOrDefaultAsync(x => x.Id == id && x.Published && !x.Archived, ct);

    public async Task<string[]> WordTranslations(Guid id, CancellationToken ct = default)
    {
        var word = await Word(id, ct);
        if (word is null) return [];
        var key = VocabularyWords.Normalize(word.Ossetian);
        if (key.Length == 0) return [word.Russian];
        var words = await db.Words.AsNoTracking().Where(x => x.Published && !x.Archived)
            .Select(x => new { x.Ossetian, x.Russian }).ToListAsync(ct);
        return words.Where(x => VocabularyWords.Normalize(x.Ossetian) == key)
            .Select(x => x.Russian).Where(x => !string.IsNullOrWhiteSpace(x)).DistinctBy(VocabularyWords.Normalize).ToArray();
    }

    public async Task<List<WordEntry>> WordsByIds(Guid[] ids, CancellationToken ct = default)
    {
        if (ids.Length == 0) return [];
        var found = await db.Words.AsNoTracking()
            .Where(x => ids.Contains(x.Id) && x.Published && !x.Archived).ToListAsync(ct);
        var byId = found.ToDictionary(x => x.Id);
        // Порядок задаёт вызывающая сторона, отсутствующие слова пропускаются — как в цикле по Word.
        var result = new List<WordEntry>(ids.Length);
        foreach (var id in ids)
            if (byId.TryGetValue(id, out var word)) result.Add(word);
        return result;
    }
    public Task<List<Book>> Books(CancellationToken ct = default) =>
        db.Books.AsNoTracking().Where(x => x.Published && !x.Archived).OrderBy(x => x.Title).ToListAsync(ct);
    public Task<Book?> Book(Guid id, CancellationToken ct = default) =>
        db.Books.AsNoTracking().Include(x => x.Chapters).SingleOrDefaultAsync(x => x.Id == id && x.Published && !x.Archived, ct);
    private IQueryable<Dialogue> CatalogDialogues => db.Dialogues.AsNoTracking()
        .Where(x => x.Published && !x.Archived && !db.CourseMaterialAccesses.Any(a => a.Kind == "dialogue" && a.MaterialId == x.Id && (!a.InCatalog || a.Blocked)));
    public Task<List<Dialogue>> Dialogues(CancellationToken ct = default) =>
        CatalogDialogues.OrderBy(x => x.Title).ThenBy(x => x.Id).ToListAsync(ct);
    public Task<Dialogue?> Dialogue(Guid id, CancellationToken ct = default) =>
        CatalogDialogues.SingleOrDefaultAsync(x => x.Id == id, ct);
    private IQueryable<Matching> CatalogMatchings => db.Matchings.AsNoTracking()
        .Where(x => x.Published && !x.Archived && !db.CourseMaterialAccesses.Any(a => a.Kind == "matching" && a.MaterialId == x.Id && (!a.InCatalog || a.Blocked)));
    public Task<List<Matching>> Matchings(CancellationToken ct = default) =>
        CatalogMatchings.OrderBy(x => x.Title).ThenBy(x => x.Id).ToListAsync(ct);
    public Task<Matching?> Matching(Guid id, CancellationToken ct = default) =>
        CatalogMatchings.SingleOrDefaultAsync(x => x.Id == id, ct);
    private IQueryable<PictureMatching> CatalogPictures => db.PictureMatchings.AsNoTracking()
        .Where(x => x.Published && !x.Archived && !db.CourseMaterialAccesses.Any(a => a.Kind == "picture" && a.MaterialId == x.Id && (!a.InCatalog || a.Blocked)));
    public Task<List<PictureMatching>> Pictures(CancellationToken ct = default) =>
        CatalogPictures.OrderBy(x => x.Title).ThenBy(x => x.Id).ToListAsync(ct);
    public Task<PictureMatching?> Picture(Guid id, CancellationToken ct = default) =>
        CatalogPictures.SingleOrDefaultAsync(x => x.Id == id, ct);
    private IQueryable<Grammar> CatalogGrammars => db.Grammars.AsNoTracking()
        .Where(x => x.Published && !x.Archived && !db.CourseMaterialAccesses.Any(a => a.Kind == "grammar" && a.MaterialId == x.Id && (!a.InCatalog || a.Blocked)));
    public Task<List<Grammar>> Grammars(CancellationToken ct = default) =>
        CatalogGrammars.OrderBy(x => x.Title).ThenBy(x => x.Id).ToListAsync(ct);
    public Task<Grammar?> Grammar(Guid id, CancellationToken ct = default) =>
        CatalogGrammars.SingleOrDefaultAsync(x => x.Id == id, ct);
    private IQueryable<Grouping> CatalogGroupings => db.Groupings.AsNoTracking()
        .Where(x => x.Published && !x.Archived && !db.CourseMaterialAccesses.Any(a => a.Kind == "grouping" && a.MaterialId == x.Id && (!a.InCatalog || a.Blocked)));
    public Task<List<Grouping>> Groupings(CancellationToken ct = default) =>
        CatalogGroupings.OrderBy(x => x.Title).ThenBy(x => x.Id).ToListAsync(ct);
    public Task<Grouping?> Grouping(Guid id, CancellationToken ct = default) =>
        CatalogGroupings.SingleOrDefaultAsync(x => x.Id == id, ct);
    public Task<List<Exercise>> DraftExercises(CancellationToken ct = default) => db.Exercises.AsNoTracking().Where(x => !x.Published).ToListAsync(ct);
    public Task<List<Book>> DraftBooks(CancellationToken ct = default) => db.Books.AsNoTracking().Include(x => x.Chapters).Where(x => !x.Published).ToListAsync(ct);
    public Task<List<WordEntry>> DraftWords(CancellationToken ct = default) => db.Words.AsNoTracking().Where(x => !x.Published && x.PersonalOwnerId == null).ToListAsync(ct);
    public async Task AddExercise(Exercise exercise, CancellationToken ct = default, Guid? owner = null) {
        db.Exercises.Add(exercise);
        if (owner is Guid user)
            db.CourseMaterialAccesses.Add(new CourseMaterialAccess { Kind = exercise.Kind, MaterialId = exercise.Id, OwnerId = user });
        await db.SaveChangesAsync(ct);
    }
    public async Task AddBook(Book book, CancellationToken ct = default) { db.Books.Add(book); await db.SaveChangesAsync(ct); }
    public async Task<bool> AddChapter(BookChapter chapter, CancellationToken ct = default)
    {
        if (!await db.Books.AnyAsync(x => x.Id == chapter.BookId && !x.Published, ct)) return false;
        db.Chapters.Add(chapter);
        await db.SaveChangesAsync(ct);
        return true;
    }
    public async Task AddWord(WordEntry word, CancellationToken ct = default) { db.Words.Add(word); await db.SaveChangesAsync(ct); }
    public async Task<bool> PublishExercise(Guid id, CancellationToken ct = default) => await db.Exercises.Where(x => x.Id == id && !x.Published && x.McpCreatorId == null).ExecuteUpdateAsync(x => x.SetProperty(p => p.Published, true), ct) == 1;
    public async Task<bool> PublishBook(Guid id, CancellationToken ct = default) => await db.Books.Where(x => x.Id == id && !x.Published).ExecuteUpdateAsync(x => x.SetProperty(p => p.Published, true), ct) == 1;
    public async Task<bool> PublishWord(Guid id, CancellationToken ct = default) => await db.Words.Where(x => x.Id == id && !x.Published && x.PersonalOwnerId == null).ExecuteUpdateAsync(x => x.SetProperty(p => p.Published, true), ct) == 1;
}

public interface IProgressRepository
{
    Task<ExerciseAttempt?> ActiveAttempt(Guid userId, Guid exerciseId, CancellationToken ct = default);
    Task<ExerciseAttempt?> Attempt(Guid userId, Guid attemptId, CancellationToken ct = default);
    Task CreateAttempt(ExerciseAttempt attempt, CancellationToken ct = default);
    Task<bool> SaveDraft(Guid userId, Guid attemptId, string indicesJson, CancellationToken ct = default);
    Task<bool> CompleteAttempt(Guid userId, Guid attemptId, string answer, bool correct, CancellationToken ct = default, string? submittedIndicesJson = null);
    Task<List<SavedWord>> SavedWords(Guid userId, CancellationToken ct = default);
    Task<bool> AddWord(Guid userId, Guid wordId, CancellationToken ct = default);
    Task<bool> RemoveWord(Guid userId, Guid wordId, CancellationToken ct = default);
    Task<bool> ReviewWord(Guid userId, Guid wordId, bool correct, CancellationToken ct = default);
    Task<ReadingPosition?> ReadingPosition(Guid userId, Guid bookId, CancellationToken ct = default);
    Task SaveReadingPosition(Guid userId, Guid bookId, Guid chapterId, int tokenIndex, CancellationToken ct = default);
    Task<List<DailyActivity>> Activities(Guid userId, CancellationToken ct = default);
    Task<List<Achievement>> Achievements(Guid userId, CancellationToken ct = default);
    Task<DialogueSession?> ActiveSession(Guid userId, Guid dialogueId, CancellationToken ct = default);
    Task<DialogueSession?> Session(Guid userId, Guid sessionId, CancellationToken ct = default);
    Task CreateSession(DialogueSession session, CancellationToken ct = default);
    Task<bool> SaveSessionState(Guid userId, Guid sessionId, int expectedRevision, string stateJson, int attempts, int errors, int hints, int turnsCompleted, CancellationToken ct = default);
    Task<bool> CompleteSession(Guid userId, Guid sessionId, int expectedRevision, CancellationToken ct = default);
    Task<List<DialogueSession>> SessionHistory(Guid userId, CancellationToken ct = default);
}

public sealed class EfProgressRepository(AdamDbContext db) : IProgressRepository
{
    public Task<ExerciseAttempt?> ActiveAttempt(Guid userId, Guid exerciseId, CancellationToken ct = default) =>
        db.Attempts.AsNoTracking().Where(x => x.UserId == userId && x.ExerciseId == exerciseId && x.LessonRunId == null && x.CompletedAt == null).OrderByDescending(x => x.StartedAt).FirstOrDefaultAsync(ct);
    public Task<ExerciseAttempt?> Attempt(Guid userId, Guid attemptId, CancellationToken ct = default) =>
        db.Attempts.AsNoTracking().SingleOrDefaultAsync(x => x.UserId == userId && x.Id == attemptId, ct);
    public async Task CreateAttempt(ExerciseAttempt attempt, CancellationToken ct = default) { db.Attempts.Add(attempt); await db.SaveChangesAsync(ct); }
    public async Task<bool> SaveDraft(Guid userId, Guid attemptId, string indicesJson, CancellationToken ct = default) =>
        await db.Attempts.Where(x => x.Id == attemptId && x.UserId == userId && x.CompletedAt == null)
            .ExecuteUpdateAsync(x => x.SetProperty(p => p.DraftIndicesJson, indicesJson), ct) == 1;

    public async Task<bool> CompleteAttempt(Guid userId, Guid attemptId, string answer, bool correct, CancellationToken ct = default, string? submittedIndicesJson = null)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var now = DateTimeOffset.UtcNow;
        var updated = await db.Attempts.Where(x => x.Id == attemptId && x.UserId == userId && x.CompletedAt == null)
            .ExecuteUpdateAsync(x => x.SetProperty(p => p.CompletedAt, now).SetProperty(p => p.SubmittedAnswer, answer).SetProperty(p => p.Correct, correct)
                .SetProperty(p => p.DraftIndicesJson, p => submittedIndicesJson ?? p.DraftIndicesJson), ct);
        if (updated != 1) { await tx.RollbackAsync(ct); return false; }
        var day = DateOnly.FromDateTime(now.UtcDateTime);
        var exerciseId = await db.Attempts.Where(x => x.Id == attemptId).Select(x => x.ExerciseId).SingleAsync(ct);
        var awarded = await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO \"ExerciseRewards\" (\"UserId\", \"ExerciseId\", \"Day\") VALUES ({userId}, {exerciseId}, {day}) ON CONFLICT (\"UserId\", \"ExerciseId\", \"Day\") DO NOTHING", ct);
        if (awarded == 0) { await tx.CommitAsync(ct); return true; }
        await AwardDailyAsync(userId, day, now, ct);
        await tx.CommitAsync(ct);
        return true;
    }

    private Task AwardDailyAsync(Guid userId, DateOnly day, DateTimeOffset now, CancellationToken ct) =>
        DailyActivityWriter.Record(db, userId, day, now, 10, ct);

    public async Task<List<SavedWord>> SavedWords(Guid userId, CancellationToken ct = default)
    {
        var saved = await db.SavedWords.AsNoTracking().Include(x => x.Word)
            .Where(x => x.UserId == userId && (x.Word.Published || x.Word.PersonalOwnerId == userId))
            .OrderByDescending(x => x.Errors).ThenBy(x => x.ReviewedAt).ThenBy(x => x.AddedAt).ToListAsync(ct);
        // Several dictionary meanings of one spelling are shown as one word with all translations.
        return saved.GroupBy(x => VocabularyWords.Normalize(x.Word.Ossetian) is { Length: > 0 } key ? key : "word:" + x.WordId)
            .Select(group =>
            {
                var first = group.First();
                var word = first.Word;
                return new SavedWord
                {
                    UserId = first.UserId, WordId = first.WordId, AddedAt = first.AddedAt,
                    ReviewedAt = group.Max(x => x.ReviewedAt), Errors = group.Max(x => x.Errors),
                    Word = new WordEntry
                    {
                        Id = word.Id, Ossetian = word.Ossetian, Russian = VocabularyWords.Combine(group.Select(x => x.Word.Russian)),
                        Example = word.Example, ExampleRussian = word.ExampleRussian,
                        PersonalOwnerId = word.PersonalOwnerId, AudioPath = word.AudioPath,
                        Published = word.Published, Archived = word.Archived, Version = word.Version,
                        DictionarySenseId = word.DictionarySenseId, DictionaryNote = word.DictionaryNote
                    }
                };
            }).ToList();
    }
    public async Task<bool> AddWord(Guid userId, Guid wordId, CancellationToken ct = default)
    {
        if (!await db.Words.AnyAsync(x => x.Id == wordId && x.Published, ct)) return false;
        if (await db.SavedWords.AnyAsync(x => x.UserId == userId && x.WordId == wordId, ct)) return true;
        db.SavedWords.Add(new SavedWord { UserId = userId, WordId = wordId });
        try { await db.SaveChangesAsync(ct); return true; } catch (DbUpdateException) { return true; }
    }
    public async Task<bool> RemoveWord(Guid userId, Guid wordId, CancellationToken ct = default)
    {
        if (await db.Words.Where(x => x.Id == wordId && x.PersonalOwnerId == userId).ExecuteDeleteAsync(ct) > 0) return true;
        var spelling = await db.Words.AsNoTracking().Where(x => x.Id == wordId).Select(x => x.Ossetian).SingleOrDefaultAsync(ct);
        if (spelling is null) return false;
        var key = VocabularyWords.Normalize(spelling);
        var saved = await db.SavedWords.AsNoTracking().Where(x => x.UserId == userId)
            .Select(x => new { x.WordId, x.Word.Ossetian }).ToListAsync(ct);
        var matching = key.Length == 0
            ? saved.Where(x => x.WordId == wordId).Select(x => x.WordId).ToArray()
            : saved.Where(x => VocabularyWords.Normalize(x.Ossetian) == key).Select(x => x.WordId).ToArray();
        if (matching.Length == 0) return false;
        var removed = await db.SavedWords.Where(x => x.UserId == userId && matching.Contains(x.WordId)).ExecuteDeleteAsync(ct);
        await db.Words.Where(x => x.PersonalOwnerId == userId && matching.Contains(x.Id)).ExecuteDeleteAsync(ct);
        return removed > 0;
    }
    public async Task<bool> ReviewWord(Guid userId, Guid wordId, bool correct, CancellationToken ct = default) =>
        await db.SavedWords.Where(x => x.UserId == userId && x.WordId == wordId)
            .ExecuteUpdateAsync(x => x.SetProperty(p => p.ReviewedAt, DateTimeOffset.UtcNow)
                .SetProperty(p => p.Errors, p => correct ? p.Errors : p.Errors + 1), ct) == 1;
    public Task<ReadingPosition?> ReadingPosition(Guid userId, Guid bookId, CancellationToken ct = default) =>
        db.ReadingPositions.AsNoTracking().SingleOrDefaultAsync(x => x.UserId == userId && x.BookId == bookId, ct);
    public async Task SaveReadingPosition(Guid userId, Guid bookId, Guid chapterId, int tokenIndex, CancellationToken ct = default)
    {
        var now = DateTimeOffset.UtcNow;
        await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO \"ReadingPositions\" (\"UserId\", \"BookId\", \"ChapterId\", \"TokenIndex\", \"UpdatedAt\") VALUES ({userId}, {bookId}, {chapterId}, {tokenIndex}, {now}) ON CONFLICT (\"UserId\", \"BookId\") DO UPDATE SET \"ChapterId\" = EXCLUDED.\"ChapterId\", \"TokenIndex\" = EXCLUDED.\"TokenIndex\", \"UpdatedAt\" = EXCLUDED.\"UpdatedAt\"", ct);
    }
    public Task<List<DailyActivity>> Activities(Guid userId, CancellationToken ct = default) => db.DailyActivities.AsNoTracking().Where(x => x.UserId == userId).OrderByDescending(x => x.Day).ToListAsync(ct);
    public Task<List<Achievement>> Achievements(Guid userId, CancellationToken ct = default) => db.Achievements.AsNoTracking().Where(x => x.UserId == userId).ToListAsync(ct);

    public Task<DialogueSession?> ActiveSession(Guid userId, Guid dialogueId, CancellationToken ct = default) =>
        db.DialogueSessions.AsNoTracking().Where(x => x.UserId == userId && x.DialogueId == dialogueId && x.LessonRunId == null && x.CompletedAt == null).OrderByDescending(x => x.StartedAt).FirstOrDefaultAsync(ct);
    public Task<DialogueSession?> Session(Guid userId, Guid sessionId, CancellationToken ct = default) =>
        db.DialogueSessions.AsNoTracking().SingleOrDefaultAsync(x => x.UserId == userId && x.Id == sessionId, ct);
    public async Task CreateSession(DialogueSession session, CancellationToken ct = default)
    {
        db.DialogueSessions.Add(session);
        await db.SaveChangesAsync(ct);
    }
    public async Task<bool> SaveSessionState(Guid userId, Guid sessionId, int expectedRevision, string stateJson, int attempts, int errors, int hints, int turnsCompleted, CancellationToken ct = default) =>
        await db.DialogueSessions.Where(x => x.Id == sessionId && x.UserId == userId && x.CompletedAt == null && x.Revision == expectedRevision)
            .ExecuteUpdateAsync(x => x.SetProperty(p => p.StateJson, stateJson)
                .SetProperty(p => p.Attempts, attempts).SetProperty(p => p.Errors, errors)
                .SetProperty(p => p.Hints, hints).SetProperty(p => p.TurnsCompleted, turnsCompleted)
                .SetProperty(p => p.Revision, expectedRevision + 1), ct) == 1;

    public async Task<bool> CompleteSession(Guid userId, Guid sessionId, int expectedRevision, CancellationToken ct = default)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var now = DateTimeOffset.UtcNow;
        var updated = await db.DialogueSessions.Where(x => x.Id == sessionId && x.UserId == userId && x.CompletedAt == null && x.Revision == expectedRevision)
            .ExecuteUpdateAsync(x => x.SetProperty(p => p.CompletedAt, now), ct);
        if (updated != 1) { await tx.RollbackAsync(ct); return false; }
        var day = DateOnly.FromDateTime(now.UtcDateTime);
        var dialogueId = await db.DialogueSessions.Where(x => x.Id == sessionId).Select(x => x.DialogueId).SingleAsync(ct);
        var awarded = await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO \"DialogueRewards\" (\"UserId\", \"DialogueId\", \"Day\") VALUES ({userId}, {dialogueId}, {day}) ON CONFLICT (\"UserId\", \"DialogueId\", \"Day\") DO NOTHING", ct);
        if (awarded == 0) { await tx.CommitAsync(ct); return true; }
        await AwardDailyAsync(userId, day, now, ct);
        await tx.CommitAsync(ct);
        return true;
    }

    public Task<List<DialogueSession>> SessionHistory(Guid userId, CancellationToken ct = default) =>
        db.DialogueSessions.AsNoTracking().Where(x => x.UserId == userId && x.CompletedAt != null).OrderByDescending(x => x.CompletedAt).ToListAsync(ct);
}
