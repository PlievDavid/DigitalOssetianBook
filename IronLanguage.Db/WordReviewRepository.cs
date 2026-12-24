using Microsoft.EntityFrameworkCore;
using System.Text.Json.Serialization;

namespace IronLanguage.Db;

public sealed class VocabularyItem
{
    public Guid WordId { get; init; }
    public string Ossetian { get; init; } = "";
    public string Russian { get; init; } = "";
    public string Example { get; init; } = "";
    public string? AudioPath { get; init; }
    public string DictionaryNote { get; init; } = "";
    public DateTimeOffset AddedAt { get; init; }
    public int Errors { get; init; }
    public string Status { get; init; } = "";
    public DateTimeOffset? DueAt { get; init; }
    [JsonIgnore] public bool Fresh { get; init; }
}
public sealed record SavedTopicReference(Guid WordId, Guid? SenseId);
public static class SharedVocabularyWriteLock
{
    // Use a common key space and one deterministic acquisition order for every writer.
    public static async Task Take(AdamDbContext db, IEnumerable<Guid> identities, CancellationToken ct)
    {
        foreach (var identity in identities.Distinct().Order())
            await db.Database.ExecuteSqlInterpolatedAsync(
                $"SELECT pg_advisory_xact_lock(hashtextextended({"shared-vocabulary:" + identity}, 0))", ct);
    }

    public static async Task TakeSpelling(AdamDbContext db, IEnumerable<string> spellings, CancellationToken ct)
    {
        foreach (var spelling in spellings.Distinct(StringComparer.Ordinal).Order(StringComparer.Ordinal))
            await db.Database.ExecuteSqlInterpolatedAsync(
                $"SELECT pg_advisory_xact_lock(hashtextextended({"shared-vocabulary-spelling:" + spelling}, 0))", ct);
    }
}
public sealed record VocabularyPage(VocabularyItem[] Items, int Total, int Page, int Pages);
public sealed record ReviewCounts(int Total, int New, int Learning, int Mastered, int Due, int PointsToday, DateTimeOffset? NextDue, DateTimeOffset ServerNow);
public sealed record MasteryDay(DateOnly Day, int Count);
// One representative SavedWord per normalized Ossetian spelling, with every confirmed meaning in Meanings.
public sealed record ReviewSource(SavedWord Saved, WordReviewState? Forward, WordReviewState? Backward,
    WordEntry[]? Meanings = null);
public sealed record ReviewWrite(bool Award, bool MarkKnown = false, bool Introduce = false)
{
    public static implicit operator ReviewWrite(bool award) => new(award);
}

public interface IWordReviewRepository
{
    Task<(Guid WordId, bool Created)> AddPersonalWord(Guid userId, string ossetian, string russian, DateTimeOffset now, CancellationToken ct);
    Task<ReviewCounts> Counts(Guid userId, DateTimeOffset now, CancellationToken ct);
    Task<MasteryDay[]> MasteryWeek(Guid userId, DateOnly today, CancellationToken ct);
    Task RateTopicWord(Guid userId, Guid wordId, int stage, DateTimeOffset dueAt, bool known, DateTimeOffset now, CancellationToken ct);
    Task<VocabularyPage> Page(Guid userId, string search, string status, string sort, int page, int size, CancellationToken ct);
    Task<VocabularyPage> Available(Guid? userId, string search, int page, CancellationToken ct);
    Task<List<ReviewSource>> Sources(Guid userId, CancellationToken ct);
    Task<WordReviewSettings> Settings(Guid userId, CancellationToken ct);
    Task SaveSettings(WordReviewSettings settings, CancellationToken ct);
    Task<WordReviewSession?> Session(Guid userId, CancellationToken ct);
    Task<WordReviewSession> Start(Guid userId, Func<WordReviewSession?, Task<WordReviewSession>> prepare, CancellationToken ct);
    Task<WordReviewSession?> Mutate(Guid userId, Guid id, Guid? wordId, bool reverse, DateTimeOffset now,
        Func<WordReviewSession, WordReviewState?, SavedWord?, ReviewWrite> action, CancellationToken ct);
    Task<WordReviewSession?> MutateBatch(Guid userId, Guid id, (Guid WordId, bool Reverse)[] words, DateTimeOffset now,
        Func<WordReviewSession, (WordReviewState? State, SavedWord? Saved)[], bool[]> action, CancellationToken ct);
    Task<DictionarySense[]> TopicSenses(int[] rows, CancellationToken ct);
    Task<SavedTopicReference[]> SavedTopicWords(Guid userId, Guid[] wordIds, Guid[] senseIds, CancellationToken ct);
    Task<Guid[]> SavedSenseIds(Guid userId, CancellationToken ct);
    Task<Guid[]> SavedWordIds(Guid userId, CancellationToken ct);
    Task<Guid> EnsureTopicWord(WordEntry word, CancellationToken ct);
    Task<int> AddTopicWords(Guid userId, WordEntry[] words, CancellationToken ct);
}

public sealed class EfWordReviewRepository(AdamDbContext db) : IWordReviewRepository
{
    private static bool Fresh(ReviewSource source) =>
        (source.Forward is null || source.Forward.Stage < 0 && source.Forward.DueAt is null) &&
        (source.Backward is null || source.Backward.Stage < 0 && source.Backward.DueAt is null);

    private static DateTimeOffset FirstDue(ReviewSource source)
    {
        var forward = source.Forward?.DueAt ?? source.Saved.AddedAt;
        var backward = source.Backward?.DueAt ?? source.Saved.AddedAt;
        return forward < backward ? forward : backward;
    }

    private static IEnumerable<IGrouping<string, ReviewSource>> GroupSources(IEnumerable<ReviewSource> sources) =>
        sources.GroupBy(source => VocabularyWords.Normalize(source.Saved.Word.Ossetian) is { Length: > 0 } key
            ? key : "word:" + source.Saved.WordId);

    private static ReviewSource Representative(IGrouping<string, ReviewSource> group) =>
        group.OrderBy(Fresh).ThenBy(FirstDue).ThenBy(x => x.Saved.AddedAt).ThenBy(x => x.Saved.WordId).First();

    private static string CombinedRussian(IEnumerable<ReviewSource> group) =>
        VocabularyWords.Combine(group.SelectMany(x => x.Meanings ?? [x.Saved.Word]).Select(x => x.Russian));

    private static ReviewSource WithMeanings(ReviewSource representative, IGrouping<string, ReviewSource> group)
    {
        var meanings = group.SelectMany(x => x.Meanings ?? [x.Saved.Word]).ToArray();
        var saved = representative.Saved;
        var word = saved.Word;
        return representative with
        {
            Saved = new SavedWord
            {
                UserId = saved.UserId, WordId = saved.WordId, AddedAt = saved.AddedAt,
                ReviewedAt = saved.ReviewedAt, Errors = saved.Errors,
                Word = new WordEntry
                {
                    Id = word.Id, Ossetian = word.Ossetian, Russian = CombinedRussian(group),
                    Example = word.Example, ExampleRussian = word.ExampleRussian,
                    PersonalOwnerId = word.PersonalOwnerId, AudioPath = word.AudioPath,
                    Published = word.Published, Archived = word.Archived, Version = word.Version,
                    DictionarySenseId = word.DictionarySenseId, DictionaryNote = word.DictionaryNote
                }
            },
            Meanings = meanings
        };
    }

    private async Task<List<ReviewSource>> LoadSources(Guid userId, CancellationToken ct)
    {
        var words = await db.SavedWords.AsNoTracking().Include(x => x.Word)
            .Where(x => x.UserId == userId && !x.Word.Archived && (x.Word.Published || x.Word.PersonalOwnerId == userId))
            .OrderBy(x => x.AddedAt).ThenBy(x => x.WordId).ToListAsync(ct);
        var states = await db.WordReviewStates.AsNoTracking().Where(x => x.UserId == userId).ToListAsync(ct);
        var byKey = states.ToDictionary(x => (x.WordId, x.Reverse));
        return words.Select(x => new ReviewSource(x, byKey.GetValueOrDefault((x.WordId, false)),
            byKey.GetValueOrDefault((x.WordId, true)), [x.Word])).ToList();
    }

    private async Task<List<VocabularyItem>> Items(Guid userId, CancellationToken ct)
    {
        var groups = GroupSources(await LoadSources(userId, ct));
        var items = new List<VocabularyItem>();
        foreach (var group in groups)
        {
            var groupSources = group.ToArray();
            var representative = Representative(group);
            var words = groupSources.SelectMany(x => x.Meanings ?? [x.Saved.Word]).ToArray();
            var fresh = Fresh(representative);
            // A missing direction on an introduced word is due immediately, even in older records.
            var forwardDue = representative.Forward == null ? representative.Saved.AddedAt : representative.Forward.DueAt ?? representative.Saved.AddedAt;
            var backwardDue = representative.Backward == null ? representative.Saved.AddedAt : representative.Backward.DueAt ?? representative.Saved.AddedAt;
            items.Add(new VocabularyItem
            {
                WordId = representative.Saved.WordId, Ossetian = representative.Saved.Word.Ossetian,
                Russian = VocabularyWords.Combine(words.Select(x => x.Russian)),
                Example = words.Select(x => x.Example).FirstOrDefault(x => !string.IsNullOrWhiteSpace(x)) ?? "",
                AudioPath = words.Select(x => x.AudioPath).FirstOrDefault(x => !string.IsNullOrWhiteSpace(x)),
                DictionaryNote = words.Select(x => x.DictionaryNote).FirstOrDefault(x => !string.IsNullOrWhiteSpace(x)) ?? "",
                AddedAt = groupSources.Min(x => x.Saved.AddedAt),
                Errors = groupSources.Sum(x => x.Saved.Errors + (x.Forward?.Errors ?? 0) + (x.Backward?.Errors ?? 0)),
                Status = representative.Forward is { Mastered: true } && representative.Backward is { Mastered: true } ? "mastered" : "learning",
                Fresh = fresh,
                DueAt = fresh ? null : forwardDue < backwardDue ? forwardDue : backwardDue
            });
        }
        return items;
    }

    public async Task<ReviewCounts> Counts(Guid userId, DateTimeOffset now, CancellationToken ct)
    {
        var items = await Items(userId, ct);
        var total = items.Count;
        var fresh = items.Count(x => x.Fresh);
        var mastered = items.Count(x => x.Status == "mastered");
        var due = items.Count(x => x.DueAt <= now);
        var next = items.Where(x => x.DueAt > now).Min(x => x.DueAt);
        var day = DateOnly.FromDateTime(now.UtcDateTime);
        var points = await db.WordReviewRewards.CountAsync(x => x.UserId == userId && x.Day == day, ct);
        return new(total, fresh, total - mastered, mastered, due, points, next, now);
    }

    public async Task<MasteryDay[]> MasteryWeek(Guid userId, DateOnly today, CancellationToken ct)
    {
        var first = today.AddDays(-6);
        var days = await db.WordReviewMasteries.AsNoTracking()
            .Where(x => x.UserId == userId && x.Day >= first && x.Day <= today)
            .GroupBy(x => x.Day).Select(group => new MasteryDay(group.Key, group.Count())).ToArrayAsync(ct);
        var counts = days.ToDictionary(x => x.Day, x => x.Count);
        return Enumerable.Range(0, 7).Select(offset => first.AddDays(offset))
            .Select(day => new MasteryDay(day, counts.GetValueOrDefault(day))).ToArray();
    }

    public async Task<VocabularyPage> Available(Guid? userId, string search, int page, CancellationToken ct)
    {
        var query = db.Words.AsNoTracking().Where(x => x.Published && !x.Archived);
        var words = await query.OrderBy(x => x.Ossetian).ThenBy(x => x.Id).ToListAsync(ct);
        var savedKeys = userId is Guid owner
            ? (await db.SavedWords.AsNoTracking().Where(x => x.UserId == owner).Select(x => x.Word.Ossetian).ToListAsync(ct))
                .Select(VocabularyWords.Normalize).ToHashSet()
            : new HashSet<string>();
        var groups = words.GroupBy(x => VocabularyWords.Normalize(x.Ossetian) is { Length: > 0 } key ? key : "word:" + x.Id)
            .Select(group => group.ToArray())
            .Where(group => !savedKeys.Contains(VocabularyWords.Normalize(group[0].Ossetian)))
            .Select(group => new VocabularyItem
            {
                WordId = group[0].Id, Ossetian = group[0].Ossetian,
                Russian = VocabularyWords.Combine(group.Select(x => x.Russian)),
                Example = group.Select(x => x.Example).FirstOrDefault(x => !string.IsNullOrWhiteSpace(x)) ?? "",
                AudioPath = group.Select(x => x.AudioPath).FirstOrDefault(x => !string.IsNullOrWhiteSpace(x)),
                DictionaryNote = group.Select(x => x.DictionaryNote).FirstOrDefault(x => !string.IsNullOrWhiteSpace(x)) ?? "",
                Status = "available"
            })
            .Where(x => search.Length == 0 || VocabularyWords.Normalize(x.Ossetian).Contains(search) ||
                VocabularyWords.Normalize(x.Russian).Contains(search))
            .OrderBy(x => x.Ossetian).ThenBy(x => x.WordId).ToArray();
        var total = groups.Length;
        var pages = Math.Max(1, (int)Math.Ceiling(total / 30d));
        page = Math.Clamp(page, 1, pages);
        return new(groups.Skip((page - 1) * 30).Take(30).ToArray(), total, page, pages);
    }

    public async Task<VocabularyPage> Page(Guid userId, string search, string status, string sort, int page, int size, CancellationToken ct)
    {
        var items = await Items(userId, ct);
        if (search.Length > 0)
            items = items.Where(x => VocabularyWords.Normalize(x.Ossetian).Contains(search) ||
                VocabularyWords.Normalize(x.Russian).Contains(search)).ToList();
        if (status != "all") items = items.Where(x => x.Status == status).ToList();
        var total = items.Count;
        var pages = Math.Max(1, (int)Math.Ceiling(total / (double)size));
        page = Math.Clamp(page, 1, pages);
        IOrderedEnumerable<VocabularyItem> ordered = sort switch
        {
            "recent" => items.OrderByDescending(x => x.AddedAt),
            "alphabet" => items.OrderBy(x => x.Ossetian),
            "errors" => items.OrderByDescending(x => x.Errors).ThenBy(x => x.DueAt == null).ThenBy(x => x.DueAt),
            _ => items.OrderBy(x => x.DueAt == null).ThenBy(x => x.DueAt)
        };
        return new(ordered.ThenBy(x => x.WordId).Skip((page - 1) * size).Take(size).ToArray(), total, page, pages);
    }

    public async Task<List<ReviewSource>> Sources(Guid userId, CancellationToken ct) =>
        GroupSources(await LoadSources(userId, ct)).Select(group => WithMeanings(Representative(group), group)).ToList();

    public async Task<WordReviewSettings> Settings(Guid userId, CancellationToken ct) =>
        await db.WordReviewSettings.AsNoTracking().SingleOrDefaultAsync(x => x.UserId == userId, ct) ?? new() { UserId = userId };

    private Task Lock(Guid userId, CancellationToken ct) =>
        db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({"word-review:" + userId}, 0))", ct);

    public async Task<(Guid WordId, bool Created)> AddPersonalWord(Guid userId, string ossetian, string russian, DateTimeOffset now, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await Lock(userId, ct);
        var existing = await db.Words.Where(x => x.PersonalOwnerId == userId && x.Ossetian == ossetian && x.Russian == russian)
            .Select(x => (Guid?)x.Id).FirstOrDefaultAsync(ct);
        if (existing is Guid id) return (id, false);

        var word = new WordEntry { PersonalOwnerId = userId, Ossetian = ossetian, Russian = russian };
        db.SavedWords.Add(new SavedWord { UserId = userId, Word = word, WordId = word.Id, AddedAt = now });
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return (word.Id, true);
    }

    private async Task RecordMastery(Guid userId, Guid wordId, DateTimeOffset now, CancellationToken ct)
    {
        if (!await db.WordReviewMasteries.AnyAsync(x => x.UserId == userId && x.WordId == wordId, ct))
            db.WordReviewMasteries.Add(new() { UserId = userId, WordId = wordId, Day = DateOnly.FromDateTime(now.UtcDateTime) });
    }

    public async Task RateTopicWord(Guid userId, Guid wordId, int stage, DateTimeOffset dueAt, bool known, DateTimeOffset now, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await Lock(userId, ct);
        if (!await db.Words.AnyAsync(x => x.Id == wordId && x.Published && !x.Archived, ct))
            throw new ArgumentException("Это слово сейчас недоступно.");

        // The first successful save wins, including saves from reading or other tabs.
        var inserted = await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO "SavedWords" ("UserId", "WordId", "AddedAt", "Errors")
            VALUES ({userId}, {wordId}, {now}, 0) ON CONFLICT ("UserId", "WordId") DO NOTHING
            """, ct);
        if (inserted == 1)
        {
            db.WordReviewStates.AddRange(
                new WordReviewState { UserId = userId, WordId = wordId, Stage = stage, DueAt = dueAt, Mastered = known },
                new WordReviewState { UserId = userId, WordId = wordId, Reverse = true, Stage = stage, DueAt = dueAt, Mastered = known });
            if (known) await RecordMastery(userId, wordId, now, ct);
            await db.SaveChangesAsync(ct);
        }
        await tx.CommitAsync(ct);
    }

    public async Task SaveSettings(WordReviewSettings settings, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await Lock(settings.UserId, ct);
        var current = await db.WordReviewSettings.SingleOrDefaultAsync(x => x.UserId == settings.UserId, ct);
        if (current is null) db.WordReviewSettings.Add(settings);
        else current.DirectInput = settings.DirectInput;
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }

    public Task<WordReviewSession?> Session(Guid userId, CancellationToken ct) =>
        db.WordReviewSessions.AsNoTracking().SingleOrDefaultAsync(x => x.UserId == userId, ct);

    public async Task<WordReviewSession> Start(Guid userId,
        Func<WordReviewSession?, Task<WordReviewSession>> prepare, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await Lock(userId, ct);
        // Compare the current session and read the schedule under the same lock as answers.
        // A stale tab or empty mode must not replace the resumable snapshot.
        var session = await prepare(await Session(userId, ct));
        await db.WordReviewSessions.Where(x => x.UserId == session.UserId).ExecuteDeleteAsync(ct);
        foreach (var tracked in db.ChangeTracker.Entries<WordReviewSession>().Where(x => x.Entity.UserId == session.UserId).ToArray())
            tracked.State = EntityState.Detached;
        db.WordReviewSessions.Add(session);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return session;
    }

    public async Task<WordReviewSession?> Mutate(Guid userId, Guid id, Guid? wordId, bool reverse, DateTimeOffset now,
        Func<WordReviewSession, WordReviewState?, SavedWord?, ReviewWrite> action, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await Lock(userId, ct);
        // Reload under the user lock rather than reusing an earlier tracked copy from this request.
        foreach(var entry in db.ChangeTracker.Entries<WordReviewSession>().Where(x=>x.Entity.UserId==userId).ToArray())entry.State=EntityState.Detached;
        foreach(var entry in db.ChangeTracker.Entries<WordReviewState>().Where(x=>x.Entity.UserId==userId&&x.Entity.WordId==wordId&&x.Entity.Reverse==reverse).ToArray())entry.State=EntityState.Detached;
        foreach(var entry in db.ChangeTracker.Entries<SavedWord>().Where(x=>x.Entity.UserId==userId&&x.Entity.WordId==wordId).ToArray())entry.State=EntityState.Detached;
        var session = await db.WordReviewSessions.SingleOrDefaultAsync(x => x.UserId == userId && x.Id == id, ct);
        if (session is null) return null;
        var saved = wordId is null ? null : await db.SavedWords.Include(x => x.Word)
            .SingleOrDefaultAsync(x => x.UserId == userId && x.WordId == wordId, ct);
        var state = wordId is null ? null : await db.WordReviewStates.SingleOrDefaultAsync(x => x.UserId == userId && x.WordId == wordId && x.Reverse == reverse, ct);
        var created = state is null && saved is not null;
        if (created) state = new() { UserId = userId, WordId = wordId!.Value, Reverse = reverse };
        var wasMastered = state?.Mastered == true;
        var write = action(session, state, saved);
        if (created && state!.DueAt is not null) db.WordReviewStates.Add(state);
        if ((write.MarkKnown || write.Introduce) && state is not null && wordId is Guid wholeWord)
        {
            var other = await db.WordReviewStates.SingleOrDefaultAsync(x => x.UserId == userId && x.WordId == wholeWord && x.Reverse != reverse, ct);
            if (other is null) { other = new() { UserId = userId, WordId = wholeWord, Reverse = !reverse }; db.WordReviewStates.Add(other); }
            other.Stage = write.MarkKnown ? state.Stage : other.Stage < 0 ? -1 : Math.Max(0,other.Stage - 1);
            other.DueAt = write.MarkKnown ? state.DueAt : now; other.Mastered = write.MarkKnown;
        }
        if (!wasMastered && state?.Mastered == true &&
            (write.MarkKnown || await db.WordReviewStates.AnyAsync(x => x.UserId == userId && x.WordId == state.WordId && x.Reverse != reverse && x.Mastered, ct)))
            await RecordMastery(userId, state.WordId, now, ct);

        if (write.Award && wordId is Guid value)
        {
            var day = DateOnly.FromDateTime(now.UtcDateTime);
            var rewarded = await db.WordReviewRewards.AnyAsync(x => x.UserId == userId && x.WordId == value && x.Day == day, ct);
            var points = !rewarded && await db.WordReviewRewards.CountAsync(x => x.UserId == userId && x.Day == day, ct) < 20 ? 1 : 0;
            if (points > 0) db.WordReviewRewards.Add(new() { UserId = userId, WordId = value, Day = day });
            session.Points += points;
            await DailyActivityWriter.Record(db, userId, day, now, points, ct);
        }
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return session;
    }

    public async Task<WordReviewSession?> MutateBatch(Guid userId, Guid id, (Guid WordId, bool Reverse)[] words, DateTimeOffset now,
        Func<WordReviewSession, (WordReviewState? State, SavedWord? Saved)[], bool[]> action, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await Lock(userId, ct);
        foreach (var entry in db.ChangeTracker.Entries<WordReviewSession>().Where(x => x.Entity.UserId == userId).ToArray()) entry.State = EntityState.Detached;
        foreach (var entry in db.ChangeTracker.Entries<WordReviewState>().Where(x => x.Entity.UserId == userId).ToArray()) entry.State = EntityState.Detached;
        foreach (var entry in db.ChangeTracker.Entries<SavedWord>().Where(x => x.Entity.UserId == userId).ToArray()) entry.State = EntityState.Detached;
        var session = await db.WordReviewSessions.SingleOrDefaultAsync(x => x.UserId == userId && x.Id == id, ct);
        if (session is null) return null;
        var ids = words.Select(x => x.WordId).Distinct().ToArray();
        var saved = await db.SavedWords.Include(x => x.Word).Where(x => x.UserId == userId && ids.Contains(x.WordId)).ToArrayAsync(ct);
        var states = await db.WordReviewStates.Where(x => x.UserId == userId && ids.Contains(x.WordId)).ToArrayAsync(ct);
        var entries = words.Select(x => (State: states.FirstOrDefault(s => s.WordId == x.WordId && s.Reverse == x.Reverse), Saved: saved.FirstOrDefault(s => s.WordId == x.WordId))).ToArray();
        for (var i = 0; i < entries.Length; i++)
            if (entries[i].State is null && entries[i].Saved is not null)
                entries[i].State = new() { UserId = userId, WordId = words[i].WordId, Reverse = words[i].Reverse };
        var awards = action(session, entries);
        foreach (var (state, _) in entries)
            if (state?.DueAt is not null && db.Entry(state).State == EntityState.Detached) db.WordReviewStates.Add(state);
        var day = DateOnly.FromDateTime(now.UtcDateTime);
        var rewarded = (await db.WordReviewRewards.Where(x => x.UserId == userId && x.Day == day).Select(x => x.WordId).ToArrayAsync(ct)).ToHashSet();
        var points = 0;
        for (var i = 0; i < words.Length; i++)
            if (awards[i] && rewarded.Count < 20 && rewarded.Add(words[i].WordId))
            {
                db.WordReviewRewards.Add(new() { UserId = userId, WordId = words[i].WordId, Day = day });
                points++;
            }
        session.Points += points;
        if (awards.Any(x => x)) await DailyActivityWriter.Record(db, userId, day, now, points, ct);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return session;
    }

    public Task<DictionarySense[]> TopicSenses(int[] rows, CancellationToken ct) =>
        db.DictionarySenses.AsNoTracking().Where(x => x.Active && rows.Contains(x.SourceRow)).ToArrayAsync(ct);

    public async Task<SavedTopicReference[]> SavedTopicWords(Guid userId, Guid[] wordIds, Guid[] senseIds, CancellationToken ct)
    {
        var saved = await db.SavedWords.AsNoTracking()
            .Where(x => x.UserId == userId && x.Word.Published && !x.Word.Archived)
            .Select(x => new { x.WordId, SenseId = x.Word.DictionarySenseId, x.Word.Ossetian }).ToListAsync(ct);
        var keys = saved.Where(x => x.SenseId is not null).Select(x => VocabularyWords.Normalize(x.Ossetian)).ToHashSet();
        var matchingSenseIds = keys.Count == 0 ? new HashSet<Guid>() :
            (await db.DictionarySenses.AsNoTracking().Where(x => x.Active && senseIds.Contains(x.Id))
                .Select(x => new { x.Id, x.Ossetian }).ToListAsync(ct))
            .Where(x => keys.Contains(VocabularyWords.Normalize(x.Ossetian))).Select(x => x.Id).ToHashSet();
        return saved.Where(x => wordIds.Contains(x.WordId) ||
                x.SenseId is Guid sense && (senseIds.Contains(sense) || matchingSenseIds.Contains(sense)))
            .Select(x => new SavedTopicReference(x.WordId, x.SenseId)).ToArray();
    }

    public async Task<Guid[]> SavedSenseIds(Guid userId, CancellationToken ct)
    {
        var spellings = await db.SavedWords.AsNoTracking()
            .Where(x => x.UserId == userId && x.Word.DictionarySenseId != null)
            .Select(x => x.Word.Ossetian).ToListAsync(ct);
        var keys = spellings.Select(VocabularyWords.Normalize).ToHashSet();
        if (keys.Count == 0) return [];
        var senses = await db.DictionarySenses.AsNoTracking().Where(x => x.Active)
            .Select(x => new { x.Id, x.Ossetian }).ToListAsync(ct);
        return senses.Where(x => keys.Contains(VocabularyWords.Normalize(x.Ossetian)))
            .Select(x => x.Id).Distinct().ToArray();
    }

    public Task<Guid[]> SavedWordIds(Guid userId, CancellationToken ct) =>
        db.SavedWords.Where(x => x.UserId == userId).Select(x => x.WordId).ToArrayAsync(ct);

    private static IEnumerable<Guid> Identities(WordEntry word)
    {
        yield return word.Id;
        if (word.DictionarySenseId is Guid sense) yield return sense;
    }

    private static bool MatchesSource(WordEntry existing, WordEntry word) =>
        existing.DictionarySenseId == word.DictionarySenseId && word.DictionarySenseId is not null ||
        existing.Id == word.Id && (existing.DictionarySenseId is null || word.DictionarySenseId is null);

    private WordEntry ResolveSharedWord(WordEntry word, IEnumerable<WordEntry> matches)
    {
        // Keep an already-linked dictionary card, including older records with a different WordId.
        var found = matches.FirstOrDefault(x => x.DictionarySenseId is not null) ?? matches.FirstOrDefault();
        if (found is null)
        {
            // A CSV coordinate previously linked to a different value is not the same sense.
            if (db.Words.Local.Any(x => x.Id == word.Id))
                throw new ArgumentException("Исходное значение слова изменилось.");
            db.Words.Add(word);
            return word;
        }
        if (!found.Published || found.Archived) throw new ArgumentException("Слово из этой темы сейчас недоступно.");
        if (found.DictionarySenseId is null && word.DictionarySenseId is not null)
        {
            // Bind the old pre-import card in place; its ID, saved links and reviews are unchanged.
            found.DictionarySenseId = word.DictionarySenseId;
            found.DictionaryNote = word.DictionaryNote;
        }
        return found;
    }

    private Task<WordEntry[]> SharedCandidates(WordEntry[] words, CancellationToken ct)
    {
        var ids = words.Select(x => x.Id).ToArray();
        var senses = words.Where(x => x.DictionarySenseId is not null).Select(x => x.DictionarySenseId!.Value).ToArray();
        return db.Words.Where(x => ids.Contains(x.Id) || x.DictionarySenseId != null && senses.Contains(x.DictionarySenseId.Value)).ToArrayAsync(ct);
    }

    public async Task<int> AddTopicWords(Guid userId, WordEntry[] words, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await Lock(userId, ct);
        await SharedVocabularyWriteLock.Take(db, words.SelectMany(Identities), ct);
        await SharedVocabularyWriteLock.TakeSpelling(db, words.Select(x => VocabularyWords.Normalize(x.Ossetian)), ct);
        var existing = (await SharedCandidates(words, ct)).ToList();
        var ids = existing.Select(x => x.Id).ToArray();
        var savedIds = (await db.SavedWords.Where(x => x.UserId == userId && ids.Contains(x.WordId))
            .Select(x => x.WordId).ToArrayAsync(ct)).ToHashSet();
        var savedSpellings = (await db.SavedWords.AsNoTracking().Where(x => x.UserId == userId)
            .Select(x => x.Word.Ossetian).ToListAsync(ct)).Select(VocabularyWords.Normalize).ToHashSet();
        var toSave = new HashSet<Guid>();
        foreach (var word in words)
        {
            var matches = existing.Where(x => MatchesSource(x, word)).ToArray();
            var resolved = ResolveSharedWord(word, matches);
            if (!existing.Contains(resolved)) existing.Add(resolved);
            var spelling = VocabularyWords.Normalize(word.Ossetian);
            // Several meanings of the same spelling are one word in the learner's vocabulary.
            if (spelling.Length == 0 || savedSpellings.Contains(spelling)) continue;
            // If both historical IDs already exist, do not generate a second card for this user.
            if (!matches.Any(x => x.Published && !x.Archived && savedIds.Contains(x.Id)))
                toSave.Add(resolved.Id);
            savedSpellings.Add(spelling);
        }
        await db.SaveChangesAsync(ct);
        var added = 0;
        foreach (var wordId in toSave)
            added += await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO "SavedWords" ("UserId", "WordId", "AddedAt", "Errors")
                VALUES ({userId}, {wordId}, {DateTimeOffset.UtcNow}, 0)
                ON CONFLICT ("UserId", "WordId") DO NOTHING
                """, ct);
        await tx.CommitAsync(ct);
        return added;
    }

    public async Task<Guid> EnsureTopicWord(WordEntry word, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await SharedVocabularyWriteLock.Take(db, Identities(word), ct);
        await SharedVocabularyWriteLock.TakeSpelling(db, [VocabularyWords.Normalize(word.Ossetian)], ct);
        var existing = await SharedCandidates([word], ct);
        var resolved = ResolveSharedWord(word, existing.Where(x => MatchesSource(x, word)).ToArray());
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return resolved.Id;
    }
}
