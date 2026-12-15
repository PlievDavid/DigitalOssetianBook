using System.Text.Json;
using IronLanguage.Db;
using IronLanguage.Web.Services;
using Microsoft.EntityFrameworkCore;

internal static class ReviewScheduleChecks
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public static async Task Run(DbContextOptions<AdamDbContext> options, JsonElement answers, Action<bool, string> check)
    {
        await using var db = new AdamDbContext(options);
        // 23:59:59 in Vladikavkaz. No dependency on the machine time zone.
        var start = new DateTimeOffset(2026, 10, 31, 20, 59, 59, TimeSpan.Zero);
        var clock = new TestClock(start);
        var repo = new EfWordReviewRepository(db);
        var service = new WordReviewService(repo, clock);
        var accounts = Enumerable.Range(0, 4)
            .Select(_ => new UserAccount { Email = $"schedule-{Guid.NewGuid():N}@example.invalid" }).ToArray();
        var owners = accounts.Select(x => x.Id).ToArray();
        var backlog = owners[0];
        var timed = owners[1];
        var legacy = owners[2];
        var tabs = owners[3];
        var words = answers.EnumerateArray().Select(x => new WordEntry
        {
            Ossetian = x.GetProperty("word").GetString()!, Russian = x.GetProperty("russian").GetString()!, Published = true
        }).DistinctBy(x => WordReviewRules.Normalize(x.Ossetian)).Take(126).ToArray();
        var ids = words.Select(x => x.Id).ToArray();

        void Save(Guid owner, int index) => db.SavedWords.Add(new SavedWord
            { UserId = owner, WordId = ids[index], AddedAt = start.AddDays(-60).AddMinutes(index) });
        void Schedule(Guid owner, int index, bool reverse, DateTimeOffset? due, int stage = 0) =>
            db.WordReviewStates.Add(new WordReviewState
                { UserId = owner, WordId = ids[index], Reverse = reverse, Stage = stage, DueAt = due });
        async Task<ReviewCardSnapshot[]> Queue(Guid owner) =>
            JsonSerializer.Deserialize<ReviewCardSnapshot[]>((await repo.Session(owner, default))!.ItemsJson, Json)!;

        try
        {
            db.Users.AddRange(accounts);
            db.Words.AddRange(words);
            db.WordReviewSettings.Add(new WordReviewSettings { UserId = backlog, DirectInput = true });
            for (var i = 0; i < words.Length; i++)
            {
                Save(backlog, i);
                if (i > 100) continue;
                Schedule(backlog, i, false, start.AddDays(i == 100 ? 2 : -1));
                Schedule(backlog, i, true, start.AddDays(i == 100 ? -44 : 2));
            }
            Save(timed, 0);
            Schedule(timed, 0, false, start.AddDays(-1));
            Schedule(timed, 0, true, start.AddDays(-20));
            Save(legacy, 0);
            Schedule(legacy, 0, false, null, 1);
            Schedule(legacy, 0, true, start.AddDays(3));
            Save(legacy, 1);
            Schedule(legacy, 1, false, start.AddDays(4), 1);
            Schedule(legacy, 1, true, start.AddDays(2), -1);
            Save(legacy, 2);
            Schedule(legacy, 2, false, start.AddDays(5), 1); // No reverse row yet.
            await db.SaveChangesAsync();
            db.ChangeTracker.Clear();
            await CheckBacklog();
            await CheckDeadlines();
            await CheckOlderRows();
            await CheckTabs();
        }
        finally
        {
            db.ChangeTracker.Clear();
            await db.SavedWords.Where(x => owners.Contains(x.UserId)).ExecuteDeleteAsync();
            await db.DailyActivities.Where(x => owners.Contains(x.UserId)).ExecuteDeleteAsync();
            await db.Achievements.Where(x => owners.Contains(x.UserId)).ExecuteDeleteAsync();
            await db.Users.Where(x => owners.Contains(x.Id)).ExecuteDeleteAsync();
            await db.Words.Where(x => ids.Contains(x.Id) && !db.SavedWords.Any(saved => saved.WordId == x.Id)).ExecuteDeleteAsync();
        }

        async Task CheckBacklog()
        {
            var counts = await repo.Counts(backlog, start, default);
            check(counts is { New: 25, Due: 101, Total: 126 } && counts.ServerNow == start, "Summary keeps fresh and due words separate");
            var list = await repo.Page(backlog, "", "all", "due", 1, 30, default);
            check(list.Items[0].WordId == ids[100] && list.Items[0].DueAt == start.AddDays(-44), "Vocabulary shows the oldest reverse deadline first");
            var due = await service.Start(backlog, "due", default);
            check(due.Total == 100 && due.Card?.WordId == ids[100] && due.Card.Prompt == words[100].Russian,
                "Future forward date cannot hide an overdue reverse direction behind the session limit");
            check((await Queue(backlog)).All(x => !x.NewWord && x.DueAt <= start), "No future or fresh cards in a due session");
            var mixed = await service.Start(backlog, "mixed", default);
            var cards = await Queue(backlog);
            check(mixed.Total == 100 && cards[0].WordId == ids[100] && cards.Select((x, i) => x.NewWord == (i % 4 == 3)).All(x => x),
                "A large mixed session reserves every fourth position for introductions before applying the limit");
            var fresh = await service.Start(backlog, "new", default);
            check(fresh.Total == 25 && (await Queue(backlog)).All(x => x.NewWord && x.Kind == "cards"), "Fresh mode never borrows overdue cards");
            check(await db.WordReviewStates.CountAsync(x => x.UserId == backlog) == 202, "Starting sessions creates no new progress");
        }

        async Task CheckDeadlines()
        {
            var reverse = await service.Start(timed, "due", default);
            check(reverse.Total == 1 && reverse.Card?.Prompt == words[0].Russian, "One word with two overdue directions starts with its earliest due direction");
            var answer = await service.Command(timed, reverse.Id, new(0, "answer", words[0].Ossetian), default);
            var deadline = start.AddHours(12);
            check(answer is { Correct: 1, Points: 1 } && answer.Result?.NextDue == deadline, "Twenty missed days do not skip stages or backdate the next interval");
            var forward = (await repo.Sources(timed, default)).Single().Forward!;
            check(forward is { Stage: 0 } && forward.DueAt == start.AddDays(-1), "Answering the reverse direction preserves the other schedule");
            clock.Now = start.AddSeconds(1); // Local midnight, still the same UTC day.
            var direct = await service.Start(timed, "due", default);
            answer = await service.Command(timed, direct.Id, new(0, "answer", words[0].Russian), default);
            check(direct.Card?.Prompt == words[0].Ossetian && answer is { Correct: 1, Points: 0 }, "Local midnight does not grant another point for the opposite direction");
            check((await repo.Counts(timed, start.AddHours(3), default)).PointsToday == 1 &&
                  (await repo.Counts(timed, start.AddHours(3).AddSeconds(1), default)).PointsToday == 0, "Daily point window changes at 00:00 UTC exactly");

            clock.Now = deadline.AddTicks(-10); // One microsecond before the stored PostgreSQL timestamp.
            var before = await repo.Counts(timed, clock.Now, default);
            check(before.Due == 0 && before.NextDue == deadline, "Summary reports the exact first future direction");
            try { await service.Start(timed, "due", default); throw new Exception("Practice was offered early"); }
            catch (ArgumentException) { check((await service.Current(timed, default))?.Id == direct.Id, "An empty start keeps the existing session"); }
            clock.Now = deadline;
            check((await repo.Counts(timed, clock.Now, default)).Due == 1, "The exact scheduled instant is included");
            reverse = await service.Start(timed, "due", default);
            answer = await service.Command(timed, reverse.Id, new(0, "answer", "неверный ответ"), default);
            check(answer is { Errors: 1, Points: 0 } && answer.Result?.NextDue == deadline.AddHours(4), "An input error returns one stage in this direction only");
            var repeated = await service.Command(timed, reverse.Id, new(0, "answer", words[0].Ossetian), default);
            check(repeated is { Errors: 1, Points: 0, Correct: 0 } && repeated.Result == answer!.Result, "A retried failed answer cannot change the result");
            clock.Now = deadline.AddSeconds(1);
            direct = await service.Start(timed, "due", default);
            answer = await service.Command(timed, direct.Id, new(0, "answer", words[0].Russian), default);
            check(answer is { Correct: 1, Points: 1 } && answer.Result?.NextDue == clock.Now.AddDays(1), "The forward direction retained its stage and can earn a point on the new UTC day");
        }

        async Task CheckOlderRows()
        {
            clock.Now = start;
            var summary = await repo.Counts(legacy, start, default);
            var due = await service.Start(legacy, "due", default);
            check(summary is { Due: 2, New: 0 } && summary.NextDue == start.AddDays(2) && due.TotalWords == summary.Due,
                "Missing dates and directions are available; an explicit future date at stage -1 is not");
            var cards = await Queue(legacy);
            check(cards[0].WordId == ids[0] && cards[0].DueAt is null && cards[1].WordId == ids[2] && cards[1].Reverse,
                "Legacy snapshots retain null deadlines for optimistic answer checks");
            var answer = await service.Command(legacy, due.Id, new(0, "answer", words[0].Russian), default);
            check(answer?.Result is { Correct: true } && answer.Result.NextDue == start.AddDays(1), "The old stage continues without a reset");
        }

        async Task CheckTabs()
        {
            clock.Now = start;
            var empty = await repo.Counts(tabs, start, default);
            check(empty is { Total: 0, New: 0, Due: 0, NextDue: null } && await service.Current(tabs, default) is null, "Empty account has no phantom queue");
            for (var i = 0; i < 2; i++) Save(tabs, i);
            await db.SaveChangesAsync();
            async Task<ReviewSessionView?> TryStart(Guid? expected)
            {
                await using var other = new AdamDbContext(options);
                var otherService = new WordReviewService(new EfWordReviewRepository(other), clock);
                try { return await otherService.Start(tabs, "new", default, protectCurrent: true, expectedSessionId: expected); }
                catch (ReviewSessionChangedException) { return null; }
            }
            var starts = await Task.WhenAll(TryStart(null), TryStart(null));
            check(starts.Count(x => x != null) == 1, "Only one guarded start from two tabs can create the first session");
            var first = starts.Single(x => x != null)!;
            await service.Command(tabs, first.Id, new(0, "reveal"), default);
            await service.Command(tabs, first.Id, new(0, "answer", Known: true), default);
            check(await TryStart(null) is null && (await service.Current(tabs, default)) is { Correct: 1, Points: 1 }, "Stale start cannot discard a submitted answer");
            var replacements = await Task.WhenAll(TryStart(first.Id), TryStart(first.Id));
            check(replacements.Count(x => x != null) == 1, "Only one tab can replace the confirmed session");
            var next = replacements.Single(x => x != null)!;
            check(next.Id != first.Id && next.Total == 1 && await service.Command(tabs, first.Id, new(0, "next"), default) is null,
                "Replacing a session keeps progress and rejects the former ID");
            clock.Now = start.AddDays(7).AddTicks(-10);
            check((await service.Current(tabs, default))?.Id == next.Id, "Resuming works just before expiry");
            clock.Now = start.AddDays(7);
            check(await service.Current(tabs, default) is null && await service.Command(tabs, next.Id, new(0, "reveal"), default) is null,
                "Reading and posting both expire exactly seven days after start");
            var restart = await TryStart(null);
            check(restart?.Total == 1 && (await repo.Counts(tabs, clock.Now, default)).Mastered == 1, "Expired sessions never block a start or erase mastery");
            await service.Command(tabs, restart!.Id, new(0, "finish"), default);
            check(await TryStart(null) is not null, "A finished snapshot does not need confirmation");
        }
    }
}
