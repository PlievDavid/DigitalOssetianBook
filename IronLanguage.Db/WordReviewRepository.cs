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
}
public sealed record VocabularyPage(VocabularyItem[] Items, int Total, int Page, int Pages);
public sealed record ReviewCounts(int Total, int New, int Learning, int Mastered, int Due, int PointsToday, DateTimeOffset? NextDue, DateTimeOffset ServerNow);
public sealed record MasteryDay(DateOnly Day, int Count);
public sealed record ReviewSource(SavedWord Saved, WordReviewState? Forward, WordReviewState? Backward);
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
    private IQueryable<VocabularyItem> Items(Guid userId) =>
        from saved in db.SavedWords.AsNoTracking()
        where saved.UserId == userId && !saved.Word.Archived && (saved.Word.Published || saved.Word.PersonalOwnerId == userId)
        join forward in db.WordReviewStates.Where(x => !x.Reverse) on new { saved.UserId, saved.WordId } equals new { forward.UserId, forward.WordId } into fs
        from f in fs.DefaultIfEmpty()
        join backward in db.WordReviewStates.Where(x => x.Reverse) on new { saved.UserId, saved.WordId } equals new { backward.UserId, backward.WordId } into bs
        from b in bs.DefaultIfEmpty()
        let fresh = (f == null || f.Stage < 0 && f.DueAt == null) && (b == null || b.Stage < 0 && b.DueAt == null)
        // A missing direction on an introduced word is due immediately, even in older records.
        let forwardDue = f == null ? saved.AddedAt : f.DueAt ?? saved.AddedAt
        let backwardDue = b == null ? saved.AddedAt : b.DueAt ?? saved.AddedAt
        select new VocabularyItem
        {
            WordId = saved.WordId, Ossetian = saved.Word.Ossetian, Russian = saved.Word.Russian, Example = saved.Word.Example,
            AudioPath = saved.Word.AudioPath, DictionaryNote = saved.Word.DictionaryNote, AddedAt = saved.AddedAt,
            Errors = saved.Errors + (f == null ? 0 : f.Errors) + (b == null ? 0 : b.Errors),
            Status = f != null && b != null && f.Mastered && b.Mastered ? "mastered" :
                "learning",
            Fresh = fresh,
            DueAt = fresh ? null : forwardDue < backwardDue ? forwardDue : backwardDue
        };

    public async Task<ReviewCounts> Counts(Guid userId, DateTimeOffset now, CancellationToken ct)
    {
        var items = Items(userId);
        var total = await items.CountAsync(ct);
        var fresh = await items.CountAsync(x => x.Fresh, ct);
        var mastered = await items.CountAsync(x => x.Status == "mastered", ct);
        var due = await items.CountAsync(x => x.DueAt <= now, ct);
        var next = await items.Where(x => x.DueAt > now).MinAsync(x => x.DueAt, ct);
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
        var query = db.Words.AsNoTracking().Where(x => x.Published && !x.Archived &&
            (userId == null || !db.SavedWords.Any(s => s.UserId == userId && s.WordId == x.Id)));
        if (search.Length > 0)
        {
            var pattern = "%" + search.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_") + "%";
            query = query.Where(x => EF.Functions.ILike(x.Ossetian, pattern) || EF.Functions.ILike(x.Russian, pattern));
        }
        var total = await query.CountAsync(ct);
        var pages = Math.Max(1, (int)Math.Ceiling(total / 30d));
        page = Math.Clamp(page, 1, pages);
        var words = await query.OrderBy(x => x.Ossetian).ThenBy(x => x.Id).Skip((page - 1) * 30).Take(30).ToArrayAsync(ct);
        return new(words.Select(x => new VocabularyItem { WordId = x.Id, Ossetian = x.Ossetian, Russian = x.Russian,
            Example = x.Example, AudioPath = x.AudioPath, DictionaryNote = x.DictionaryNote, Status = "available" }).ToArray(), total, page, pages);
    }

    public async Task<VocabularyPage> Page(Guid userId, string search, string status, string sort, int page, int size, CancellationToken ct)
    {
        var query = Items(userId);
        if (search.Length > 0)
        {
            // Escape LIKE wildcards: user input is literal text, never a pattern or SQL.
            var pattern = "%" + search.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_") + "%";
            query = query.Where(x => EF.Functions.ILike(x.Ossetian, pattern) || EF.Functions.ILike(x.Russian, pattern));
        }
        if (status != "all") query = query.Where(x => x.Status == status);
        var total = await query.CountAsync(ct);
        var pages = Math.Max(1, (int)Math.Ceiling(total / (double)size));
        page = Math.Clamp(page, 1, pages);
        IOrderedQueryable<VocabularyItem> ordered = sort switch
        {
            "recent" => query.OrderByDescending(x => x.AddedAt),
            "alphabet" => query.OrderBy(x => x.Ossetian),
            "errors" => query.OrderByDescending(x => x.Errors).ThenBy(x => x.DueAt == null).ThenBy(x => x.DueAt),
            _ => query.OrderBy(x => x.DueAt == null).ThenBy(x => x.DueAt)
        };
        var results = await ordered.ThenBy(x => x.WordId).Skip((page - 1) * size).Take(size).ToArrayAsync(ct);
        return new(results, total, page, pages);
    }

    public async Task<List<ReviewSource>> Sources(Guid userId, CancellationToken ct)
    {
        var words = await db.SavedWords.AsNoTracking().Include(x => x.Word)
            .Where(x => x.UserId == userId && !x.Word.Archived && (x.Word.Published || x.Word.PersonalOwnerId == userId)).OrderBy(x => x.AddedAt).ThenBy(x => x.WordId).ToListAsync(ct);
        var states = await db.WordReviewStates.AsNoTracking().Where(x => x.UserId == userId).ToListAsync(ct);
        var byKey = states.ToDictionary(x => (x.WordId, x.Reverse));
        return words.Select(x => new ReviewSource(x, byKey.GetValueOrDefault((x.WordId, false)), byKey.GetValueOrDefault((x.WordId, true)))).ToList();
    }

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

    public Task<SavedTopicReference[]> SavedTopicWords(Guid userId, Guid[] wordIds, Guid[] senseIds, CancellationToken ct) =>
        db.SavedWords.Where(x => x.UserId == userId && x.Word.Published && !x.Word.Archived &&
                (wordIds.Contains(x.WordId) || x.Word.DictionarySenseId != null && senseIds.Contains(x.Word.DictionarySenseId.Value)))
            .Select(x => new SavedTopicReference(x.WordId, x.Word.DictionarySenseId)).ToArrayAsync(ct);

    public Task<Guid[]> SavedSenseIds(Guid userId, CancellationToken ct) =>
        db.SavedWords.Where(x => x.UserId == userId && x.Word.DictionarySenseId != null)
            .Select(x => x.Word.DictionarySenseId!.Value).ToArrayAsync(ct);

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
        var existing = (await SharedCandidates(words, ct)).ToList();
        var ids = existing.Select(x => x.Id).ToArray();
        var savedIds = (await db.SavedWords.Where(x => x.UserId == userId && ids.Contains(x.WordId))
            .Select(x => x.WordId).ToArrayAsync(ct)).ToHashSet();
        var toSave = new HashSet<Guid>();
        foreach (var word in words)
        {
            var matches = existing.Where(x => MatchesSource(x, word)).ToArray();
            var resolved = ResolveSharedWord(word, matches);
            if (!existing.Contains(resolved)) existing.Add(resolved);
            // If both historical IDs already exist, do not generate a second card for this user.
            if (!matches.Any(x => x.Published && !x.Archived && savedIds.Contains(x.Id)))
                toSave.Add(resolved.Id);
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
        var existing = await SharedCandidates([word], ct);
        var resolved = ResolveSharedWord(word, existing.Where(x => MatchesSource(x, word)).ToArray());
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return resolved.Id;
    }
}
