using Microsoft.EntityFrameworkCore;

namespace IronLanguage.Db;

[Flags]
public enum AchievementSource
{
    Activity = 1, Courses = 2, Exercises = 4, Dialogues = 8, Words = 16, Reviews = 32,
    Reading = 64, Crossword = 128, Wordle = 256,
    All = Activity | Courses | Exercises | Dialogues | Words | Reviews | Reading | Crossword | Wordle
}

public sealed record AchievementCheckpoint(string CountersJson, string[] Codes);

public interface IAchievementRepository
{
    Task<int> Synchronize(Guid user, AchievementSource source, bool beforeAction, DateTimeOffset now,
        Func<string, AchievementSource, Task<AchievementCheckpoint>> project, CancellationToken ct);
    Task<Achievement[]> Granted(Guid user, CancellationToken ct);
    Task<Dictionary<string, int>> Counters(Guid user, AchievementSource source, CancellationToken ct);
    Task<CourseLessonSession[]> Lessons(Guid user, CancellationToken ct);
}

public sealed class EfAchievementRepository(AdamDbContext db) : IAchievementRepository
{
    public Task<Achievement[]> Granted(Guid user, CancellationToken ct) =>
        db.Achievements.AsNoTracking().Where(a => a.UserId == user).ToArrayAsync(ct);

    // Take the initial snapshot BEFORE the first learner mutation. A concurrent first
    // request waits for the winner's transaction before it can modify learning data.
    public async Task<int> Synchronize(Guid user, AchievementSource source, bool beforeAction, DateTimeOffset now,
        Func<string, AchievementSource, Task<AchievementCheckpoint>> project, CancellationToken ct)
    {
        if (beforeAction) db.NewActivityAwards = 0;
        int mask = (int)source;
        Task<int> Flag() => db.AchievementStates.Where(s => s.UserId == user)
            .ExecuteUpdateAsync(setters => setters.SetProperty(s => s.Pending, s => s.Pending | mask), ct);

        if (beforeAction && await Flag() != 0) return 0;
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        if (beforeAction)
        {
            var inserted = await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO "AchievementStates" ("UserId", "CountersJson", "Pending")
                VALUES ({user}, {"{}"}, {mask}) ON CONFLICT ("UserId") DO NOTHING
                """, ct);
            if (inserted == 0)
            {
                await Flag();
                await tx.CommitAsync(ct);
                return 0;
            }
        }

        // Re-evaluate the calling action's group even if a concurrent projection
        // has already cleared its dirty bit. No client-supplied increments.
        var state = await db.AchievementStates.FromSqlInterpolated(
            $"SELECT * FROM \"AchievementStates\" WHERE \"UserId\" = {user} FOR UPDATE")
            .AsNoTracking().SingleAsync(ct);
        var checkpoint = await project(state.CountersJson,
            beforeAction ? AchievementSource.All : source | (AchievementSource)state.Pending);
        var count = await Award(db, user, checkpoint.Codes, now, !beforeAction, ct);
        await db.AchievementStates.Where(s => s.UserId == user).ExecuteUpdateAsync(setters => setters
            .SetProperty(s => s.CountersJson, checkpoint.CountersJson)
            .SetProperty(s => s.Pending, beforeAction ? mask : 0), ct);
        await tx.CommitAsync(ct);
        if (!beforeAction) count += db.NewActivityAwards;
        db.NewActivityAwards = 0;
        return count;
    }

    // One row, one notice, one read timestamp. Never update an existing award,
    // even when an old streak, a duplicate answer or another tab qualifies again.
    internal static Task<int> Award(AdamDbContext db, Guid user, string[] codes, DateTimeOffset now, bool notify, CancellationToken ct)
    {
        if (codes.Length == 0) return Task.FromResult(0);
        return db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO "Achievements" ("UserId", "Code", "AwardedAt", "NoticeId")
            SELECT {user}, code, {now},
                CASE WHEN {notify} AND EXISTS (SELECT 1 FROM "AchievementStates" WHERE "UserId" = {user})
                     THEN nextval('"AchievementNoticeIds"') END
            FROM unnest({codes}) AS codes(code)
            WHERE NOT EXISTS (SELECT 1 FROM "Achievements" a WHERE a."UserId" = {user} AND a."Code" = code)
            ON CONFLICT ("UserId", "Code") DO NOTHING
            """, ct);
    }

    public Task<CourseLessonSession[]> Lessons(Guid user, CancellationToken ct) =>
        db.CourseLessonSessions.AsNoTracking().Where(s => s.UserId == user)
            .Select(s => new CourseLessonSession { VersionId = s.VersionId, CourseId = s.CourseId, LessonId = s.LessonId,
                CompletedAt = s.CompletedAt, Step = s.Step, CompletedSteps = s.CompletedSteps }).ToArrayAsync(ct);

    // Only the relevant group is recomputed on a normal answer. Queries aggregate
    // one account's verified records, never loading answer text, logs or profiles.
    public async Task<Dictionary<string, int>> Counters(Guid user, AchievementSource source, CancellationToken ct)
    {
        var result = new Dictionary<string, int>(StringComparer.Ordinal);
        if (source.HasFlag(AchievementSource.Activity))
        {
            var days = await db.DailyActivities.Where(a => a.UserId == user).OrderBy(a => a.Day)
                .Select(a => new { a.Day, a.Points }).ToArrayAsync(ct);
            int best = 0, current = 0, previous = -2;
            foreach (var day in days)
            {
                current = day.Day.DayNumber == previous + 1 ? current + 1 : 1;
                best = Math.Max(best, current);
                previous = day.Day.DayNumber;
            }
            result["activeDays"] = days.Length;
            result["bestStreak"] = best;
            result["points"] = (int)Math.Min(int.MaxValue, days.Sum(d => (long)d.Points));
        }
        if (source.HasFlag(AchievementSource.Exercises))
        {
            var tally = await db.Database.SqlQuery<ExerciseTally>($"""
                SELECT count(*)::int AS "Wins", count(DISTINCT a."ExerciseId")::int AS "Different",
                  count(DISTINCT a."ExerciseId") FILTER (WHERE EXISTS (
                    SELECT 1 FROM "Attempts" earlier WHERE earlier."UserId" = a."UserId"
                    AND earlier."ExerciseId" = a."ExerciseId" AND earlier."ExerciseVersion" = a."ExerciseVersion"
                    AND earlier."Correct" = false AND earlier."CompletedAt" < a."CompletedAt"))::int AS "Corrected",
                  count(DISTINCT (a."CompletedAt" AT TIME ZONE 'UTC')::date)::int AS "Days",
                  count(DISTINCT e."Kind") FILTER (WHERE e."Kind" IN ('translation','audio','listening','choice','video'))::int AS "Kinds",
                  count(DISTINCT a."ExerciseId") FILTER (WHERE e."Kind" = 'translation')::int AS "Phrases",
                  count(DISTINCT a."ExerciseId") FILTER (WHERE e."Kind" = 'audio')::int AS "Audio",
                  count(DISTINCT a."ExerciseId") FILTER (WHERE e."Kind" = 'listening')::int AS "Listening",
                  count(DISTINCT a."ExerciseId") FILTER (WHERE e."Kind" = 'choice')::int AS "Choices"
                FROM "Attempts" a LEFT JOIN "Exercises" e ON a."ExerciseId" = e."Id"
                WHERE a."UserId" = {user} AND a."Correct" = true AND a."CompletedAt" IS NOT NULL
                """).SingleAsync(ct);
            result["exerciseWins"] = tally.Wins;
            result["correctExercises"] = tally.Different;
            result["correctedExercises"] = tally.Corrected;
            result["exerciseDays"] = tally.Days;
            result["exerciseKinds"] = tally.Kinds;
            result["translationExercises"] = tally.Phrases;
            result["audioExercises"] = tally.Audio;
            result["listeningExercises"] = tally.Listening;
            result["choiceExercises"] = tally.Choices;
        }
        if (source.HasFlag(AchievementSource.Dialogues))
        {
            var dialogs = await db.DialogueSessions.Where(d => d.UserId == user && d.CompletedAt != null && d.Attempts > d.Errors)
                .GroupBy(d => d.UserId).Select(g => new
                {
                    Total = g.Count(), Different = g.Select(d => d.DialogueId).Distinct().Count(),
                    Unaided = g.Where(d => d.Hints == 0).Select(d => d.DialogueId).Distinct().Count(),
                    Perfect = g.Where(d => d.Hints == 0 && d.Errors == 0 && d.TurnsCompleted > 0 && d.Attempts == d.TurnsCompleted)
                        .Select(d => d.DialogueId).Distinct().Count(),
                    // Skipped turns advance TurnsCompleted but are not actual answers.
                    Turns = g.Sum(d => d.Attempts - d.Errors)
                }).SingleOrDefaultAsync(ct);
            result["completedDialogues"] = dialogs?.Total ?? 0;
            result["dialogues"] = dialogs?.Different ?? 0;
            result["unaidedDialogues"] = dialogs?.Unaided ?? 0;
            result["perfectDialogues"] = dialogs?.Perfect ?? 0;
            result["dialogueTurns"] = dialogs?.Turns ?? 0;
        }
        if (source.HasFlag(AchievementSource.Words))
        {
            var words = await db.SavedWords.Where(w => w.UserId == user && !w.Word.Archived &&
                (w.Word.Published || w.Word.PersonalOwnerId == user))
                .GroupBy(w => w.UserId).Select(g => new { Total = g.Count(), Own = g.Count(w => w.Word.PersonalOwnerId == user) })
                .SingleOrDefaultAsync(ct);
            result["savedWords"] = words?.Total ?? 0;
            result["personalWords"] = words?.Own ?? 0;
        }
        if (source.HasFlag(AchievementSource.Reviews))
        {
            var reward = await db.WordReviewRewards.Where(r => r.UserId == user).GroupBy(r => r.UserId)
                .Select(g => new { Words = g.Select(r => r.WordId).Distinct().Count(), Days = g.Select(r => r.Day).Distinct().Count() })
                .SingleOrDefaultAsync(ct);
            result["reviewedWords"] = reward?.Words ?? 0;
            result["reviewDays"] = reward?.Days ?? 0;
            result["masteredWords"] = await db.WordReviewMasteries.CountAsync(m => m.UserId == user, ct);
        }
        if (source.HasFlag(AchievementSource.Reading))
            result["readingBooks"] = await db.ReadingPositions.CountAsync(r => r.UserId == user, ct);
        if (source.HasFlag(AchievementSource.Crossword))
        {
            var grid = await db.CrosswordSolvedWords.Where(w => w.UserId == user).GroupBy(w => w.UserId)
                .Select(g => new { Words = g.Count(), Levels = g.Select(w => w.LevelId).Distinct().Count() }).SingleOrDefaultAsync(ct);
            result["crosswordWords"] = grid?.Words ?? 0;
            result["crosswordLevels"] = grid?.Levels ?? 0;
        }
        if (source.HasFlag(AchievementSource.Wordle))
        {
            var wins = await db.WordleGames.Where(g => g.UserId == user && g.Won)
                .Select(g => new { g.ExpectedWord, g.Revision }).ToArrayAsync(ct);
            result["wordleWins"] = wins.Length;
            result["wordleQuickWins"] = wins.Count(w => w.Revision is >= 1 and <= 3);
            result["wordleLastWins"] = wins.Count(w => w.Revision == 6);
            result["wordleAeWins"] = wins.Count(w => w.ExpectedWord.IndexOfAny(['ӕ', 'Ӕ', 'æ', 'Æ']) >= 0);
            result["wordleDoubleWins"] = wins.Count(w => w.ExpectedWord.ToLowerInvariant().Distinct().Count() < w.ExpectedWord.Length);
        }
        return result;
    }

    private sealed record ExerciseTally(int Wins, int Different, int Corrected, int Days, int Kinds, int Phrases, int Audio, int Listening, int Choices);
}
