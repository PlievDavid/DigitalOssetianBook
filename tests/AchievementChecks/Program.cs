using IronLanguage.Db;
using IronLanguage.Web.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql;

var count = 0;
void Check(bool ok, string detail)
{
    if (!ok) throw new InvalidOperationException(detail);
    count++;
}

var rules = AchievementCatalog.Rules;
Check(rules.Count == 100 && rules.Select(x => x.Category).Distinct().Count() == 8, "Размер коллекции");
Check(rules.Select(r => string.Join(',', r.Requirements.OrderBy(x => x.Metric)
    .Select(x => $"{x.Metric}:{x.Target}"))).Distinct().Count() == 100, "Повторяются условия");
foreach (var rule in rules)
{
    var values = rule.Requirements.ToDictionary(r => r.Metric, r => r.Target);
    Check(rule.Earned(values), $"На пороге: {rule.Id}");
    foreach (var requirement in rule.Requirements)
    {
        values[requirement.Metric] = requirement.Target - 1;
        Check(!rule.Earned(values), $"Раньше срока: {rule.Id}/{requirement.Metric}");
        var card = rule.Card(values, null, 1);
        Check(!card.IsUnlocked && card.Current < card.Target, $"Прогресс: {rule.Id}");
        if (rule.Secret)
            Check(card.Id != rule.Id && card.Title != rule.Title && card.Hint != rule.Hint &&
                card.Steps.Count == 0 && card.Current == 0, $"Раскрыт секрет: {rule.Id}");
        values[requirement.Metric] = requirement.Target + 1;
        Check(rule.Earned(values), $"Выше порога: {rule.Id}");
        values[requirement.Metric] = requirement.Target;
    }
}
Console.WriteLine($"Проверок правил: {count}.");
if (args.Contains("--rules-only")) return;

var connection = Environment.GetEnvironmentVariable("ConnectionStrings__Adam") ?? throw new Exception("Укажите отдельную тестовую БД.");
var source = new NpgsqlConnectionStringBuilder(connection);
if (source.Host is not ("localhost" or "127.0.0.1" or "::1")) throw new Exception("Нужна локальная БД.");
var schema = "achievement_check_" + Guid.NewGuid().ToString("N");
await using var control = new NpgsqlConnection(connection);
await control.OpenAsync();
await using (var command = new NpgsqlCommand($"CREATE SCHEMA \"{schema}\"", control)) await command.ExecuteNonQueryAsync();
try
{
    var isolated = new NpgsqlConnectionStringBuilder(connection) { SearchPath = schema, Pooling = false }.ConnectionString;
    var options = new DbContextOptionsBuilder<AdamDbContext>()
        .UseNpgsql(isolated, o => o.MigrationsHistoryTable("__EFMigrationsHistory", schema)).Options;
    await using var db = new AdamDbContext(options);
    var ct = CancellationToken.None;
    var now = DateTimeOffset.UtcNow;
    var today = DateOnly.FromDateTime(now.UtcDateTime);
    var previous = new UserAccount { Email = "history@example.invalid" };
    var learner = new UserAccount { Email = "learner@example.invalid" };
    var peer = new UserAccount { Email = "peer@example.invalid" };
    await db.GetService<IMigrator>().MigrateAsync("20261214173806_CourseReplyNotifications");
    db.Users.AddRange(previous, learner, peer);
    db.DailyActivities.AddRange(Enumerable.Range(10, 31)
        .Select(i => new DailyActivity { UserId = previous.Id, Day = today.AddDays(-i), Points = 10 }));
    await db.SaveChangesAsync();
    await db.Database.ExecuteSqlInterpolatedAsync($"""
        INSERT INTO "Achievements" ("UserId","Code","AwardedAt") VALUES ({previous.Id},'first',{now.AddDays(-40)})
        """);
    await db.Database.MigrateAsync();

    static AchievementService Service(AdamDbContext context) =>
        new(new EfAchievementRepository(context), new EfCourseLearningRepository(context), TimeProvider.System);
    var service = Service(db);
    var inbox = new NotificationService(new EfNotificationRepository(db), new EfCourseLearningRepository(db), TimeProvider.System);
    var oldPage = await service.Page(previous.Id, ct);
    Check(oldPage.Items.Any(x => x.Id == "streak-30" && x.IsUnlocked && x.UnlockedAt == null), "Историческая серия");
    Check(!await db.AchievementStates.AnyAsync() && await db.Achievements.CountAsync() == 1, "GET не записывает данные");
    await service.Prepare(previous.Id, AchievementSource.Activity, ct);
    var history = await db.Achievements.AsNoTracking().Where(a => a.UserId == previous.Id).ToArrayAsync();
    Check(history.Length == oldPage.UnlockedCount && history.All(a => a.NoticeId == null) &&
        history.Single(x => x.Code == "first").AwardedAt < now.AddDays(-39), "История сохранена без рассылки");
    Check(await inbox.Unread(previous.Id, ct) == 0, "У старых достижений нет непрочитанного");

    var exercise = new Exercise { Kind = "translation", Published = true, OssetianAnswer = "дон", TokensJson = "[\"дон\"]" };
    db.Exercises.Add(exercise);
    await db.SaveChangesAsync();
    var progress = new EfProgressRepository(db);
    using var guests = new GuestLearningStore();
    var learning = new LearningService(new EfCatalogRepository(db), progress, guests);
    var attempt = LearningService.CreateSnapshot(exercise, learner.Id);
    await progress.CreateAttempt(attempt, ct);
    const AchievementSource action = AchievementSource.Activity | AchievementSource.Exercises;
    await service.Prepare(learner.Id, action, ct);
    Check(await learning.Answer(learner.Id, attempt.Id, [0], ct) is { Correct: true, AlreadySubmitted: false }, "Ответ не принят");
    Check(await service.Confirm(learner.Id, action, ct) == 2, "Сигнал счётчика для новых наград");
    var first = await inbox.Page(learner.Id, true, null, ct);
    Check(first.Unread == 2 && first.Entries.All(e => e.IsAward) &&
        first.Entries.Select(e => e.Name).ToHashSet().SetEquals([AchievementCatalog.ByCode["first"].Title,
            AchievementCatalog.ByCode["first-phrase"].Title]), "Первое действие даёт обе награды и только их");
    await service.Prepare(learner.Id, action, ct);
    Check(await learning.Answer(learner.Id, attempt.Id, [0], ct) is { AlreadySubmitted: true } &&
        await service.Confirm(learner.Id, action, ct) == 0, "Повторная отправка");
    var notice = first.Entries[0].Id;
    Check(await inbox.MarkAward(peer.Id, notice, ct) == null && await inbox.Unread(learner.Id, ct) == 2, "Чужая награда");
    Check(await inbox.MarkAward(learner.Id, notice, ct) != null && await inbox.MarkAward(learner.Id, notice, ct) != null &&
        await inbox.Unread(learner.Id, ct) == 1, "Повторное прочтение");

    var reviews = new EfWordReviewRepository(db);
    await service.Prepare(learner.Id, AchievementSource.Words, ct);
    await reviews.AddPersonalWord(learner.Id, "дон", "вода", now, ct);
    // Previous confirmation was interrupted after the learning data committed.
    await service.Prepare(learner.Id, action, ct);
    Check(await service.Confirm(learner.Id, action, ct) == 2, "Отложенный пересчёт слов");
    await inbox.MarkAll(learner.Id, first.Through, ct, first.ThroughAward);
    Check(await inbox.Unread(learner.Id, ct) == 2, "Новые награды не захвачены прежним «Прочитать все»");

    Task<int[]> Race(bool prepare) => Task.WhenAll(Enumerable.Range(1, 4).Select(async _ =>
    {
        await using var other = new AdamDbContext(options);
        return prepare ? await Service(other).Prepare(peer.Id, AchievementSource.Words, ct)
            : await Service(other).Confirm(peer.Id, AchievementSource.Words, ct);
    }));
    await Race(true);
    var saved = await reviews.AddPersonalWord(peer.Id, "дон", "вода", now, ct);
    Check((await Race(false)).Sum() == 2 && await inbox.Unread(peer.Id, ct) == 2, "Вкладки продублировали начисление");
    await service.Prepare(peer.Id, AchievementSource.Words, ct);
    Check(await progress.RemoveWord(peer.Id, saved.WordId, ct), "Удаление слова");
    await service.Confirm(peer.Id, AchievementSource.Words, ct);
    Check((await service.Page(peer.Id, ct)).UnlockedCount == 2, "Заработанная награда не отзывается");
    Console.WriteLine($"Проверок с PostgreSQL: {count}.");
}
finally
{
    await using var cleanup = new NpgsqlCommand($"DROP SCHEMA \"{schema}\" CASCADE", control);
    await cleanup.ExecuteNonQueryAsync();
}
