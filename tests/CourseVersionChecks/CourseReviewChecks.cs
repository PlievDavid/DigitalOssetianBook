using IronLanguage.Db;
using IronLanguage.Web.Services;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using System.Text.Json;

internal static class CourseReviewChecks
{
    internal static async Task Run(DbContextOptions<AdamDbContext> options, CourseDraft draft, Action<bool, string> check)
    {
        await using var db = new AdamDbContext(options);
        var ct = CancellationToken.None;
        var repo = new EfCourseRepository(db);
        var lessons = new EfCourseLearningRepository(db);
        var author = new CourseAuthoringService(repo);
        var reviews = new CourseReviewService(new EfCourseRatingRepository(db));
        var progress = new EfProgressRepository(db);
        using var guests = new GuestLearningStore();
        var runner = new CourseLearningService(repo, lessons, progress, new LearningService(new EfCatalogRepository(db), progress, guests), guests);
        var owner = new UserAccount { Email = "review-owner@example.invalid" };
        var admin = new UserAccount { Email = "review-admin@example.invalid" };
        var students = Enumerable.Range(1, 7).Select(i => new UserAccount
            { Email = $"reviewer-{i}@example.invalid", PublicName = i == 1 ? "private@example.invalid" : $"Читатель {i}" }).ToArray();
        db.Users.AddRange(students);
        db.Users.AddRange(owner, admin);
        db.UserRoles.Add(new IdentityUserRole<Guid> { UserId = admin.Id, RoleId = await db.Roles.Where(r => r.Name == "Admin").Select(r => r.Id).SingleAsync() });
        await db.SaveChangesAsync();
        var course = await author.Create(owner.Id, draft, ct);
        var id = course.Id;
        var first = students[0].Id;
        Task<CourseReviews?> Read(Guid? actor = null, int page = 1, bool hidden = false) => reviews.Read(id, actor, page, hidden, ct);
        check(await Read() is null && await reviews.Save(id, first, 3, null, ct) == ReviewResult.Missing, "Отзывы доступны в черновике");
        var version = (await author.Publish(id, owner.Id, 0, true, ct))!;
        var lesson = draft.Modules[0].Lessons[0];
        var block = lesson.Blocks[0].Id;
        var browser = Guid.NewGuid();
        check(await Read() is { Count: 0, Average: null, Access: "guest" }, "Пустой рейтинг не должен показывать ноль");
        var preview = (await runner.Start(id, lesson.Id, owner.Id, browser, ct, version))!;
        check(await runner.Advance(preview.Id, block, owner.Id, browser, ct) && !await db.CourseLessonSessions.AnyAsync(s => s.CourseId == id) && await Read(first) is { Access: "study" },
            "Завершённый предпросмотр открыл оценку");
        foreach (var user in students.Append(owner))
        {
            var session = (await runner.Start(id, lesson.Id, user.Id, browser, ct))!;
            if (user.Id == first)
                check(await reviews.Save(id, first, 3, null, ct) == ReviewResult.Forbidden, "Начатого урока достаточно для оценки");
            check(await runner.Advance(session.Id, block, user.Id, browser, ct), "Не завершён урок перед оценкой");
        }
        check(await reviews.Save(id, owner.Id, 5, "Реклама", ct) == ReviewResult.Forbidden, "Автор оценил свой курс");
        foreach (var (score, text) in new[] { (0, ""), (6, ""), (1, new string('я', 1001)), (2, "а\0б") })
        {
            var rejected = false;
            try { await reviews.Save(id, first, score, text, ct); } catch (ArgumentException) { rejected = true; }
            check(rejected, "Принята неверная оценка или некорректный текст");
        }
        var parallel = await Task.WhenAll(Enumerable.Range(0, 3).Select(async _ =>
        {
            await using var concurrent = new AdamDbContext(options);
            return await new CourseReviewService(new EfCourseRatingRepository(concurrent)).Save(id, first, 4, "   ", ct);
        }));
        check(parallel.All(r => r == ReviewResult.Success) && await Read() is { Count: 1, Average: 4, TextCount: 0, Items.Length: 0 },
            "Повторная отправка создала дубликат или отзыв без текста");
        await reviews.Save(id, first, 5, "  Ӕз\r\nӕ  ", ct);
        var visible = (await Read())!;
        check(visible is { Count: 1, Average: 5, TextCount: 1 } && visible.Items.Single() is { Name: "Ученик", Text: "Ӕз\nӕ", ReviewId: null }
            && !JsonSerializer.Serialize(visible).Contains('@') && !JsonSerializer.Serialize(visible).Contains(first.ToString()),
            "Публичный отзыв раскрыл контакт, идентификатор или исказил текст");
        check(await Read(first) is { Mine.Score: 5, Items.Length: 0 }, "Свой отзыв показан дважды");
        await reviews.Save(id, students[1].Id, 4, "Хорошо", ct);
        check(await Read() is { Count: 2, Average: 4.5 }, "Средняя оценка рассчитана неверно");
        var reviewId = (await Read(admin.Id))!.Items.Single(r => r.Score == 5).ReviewId!.Value;
        check(await Read(first, hidden: true) is null && await reviews.Moderate(id, owner.Id, reviewId, true, "Проверка", ct) == ReviewResult.Forbidden,
            "Обычному пользователю доступны инструменты модерации");
        await reviews.Moderate(id, admin.Id, reviewId, true, "Скрыть", ct);
        await reviews.Save(id, first, 1, "Изменено", ct);
        check(await Read() is { Count: 1, Average: 4, TextCount: 1 } && await Read(first) is { Mine.Hidden: true }
            && await Read(admin.Id, hidden: true) is { HiddenCount: 1, Items.Length: 1 }, "Скрытый отзыв попал в рейтинг после изменения");
        await reviews.Delete(id, first, ct);
        check(await Read(first) is { Mine: null } && await Read(admin.Id, hidden: true) is { HiddenCount: 0, Items.Length: 0 }
            && await db.CourseRatings.AsNoTracking().AnyAsync(r => r.ReviewId == reviewId && r.Withdrawn && r.Text == null && r.UpdatedAt == null),
            "Удалённый скрытый отзыв не очищен");
        check(await reviews.Moderate(id, admin.Id, reviewId, false, "Проверено", ct) == ReviewResult.Missing,
            "Удалённая оценка восстановлена по устаревшей ссылке");
        await reviews.Save(id, first, 1, "Новый текст", ct);
        check(await Read() is { Count: 1, Average: 4 } && await Read(first) is { Mine.Hidden: true }
            && await Read(admin.Id, hidden: true) is { HiddenCount: 1 }, "Удаление обошло модерацию");
        await reviews.Moderate(id, admin.Id, reviewId, false, "Проверено", ct);
        check(await db.AdminAudits.CountAsync(a => a.TargetId == reviewId && a.ActorId == admin.Id) == 2 && await Read() is { Count: 2, Average: 2.5 },
            "Возврат отзыва не обновил рейтинг и аудит");
        await reviews.Delete(id, first, ct);
        await reviews.Delete(id, first, ct);
        check(await Read() is { Count: 1, Average: 4 } && await Read(students[1].Id) is { Mine.Score: 4 }, "Удалена чужая оценка");
        foreach (var user in students) await reviews.Save(id, user.Id, 5, "Ӕ " + user.PublicName?.Split('@')[0], ct);
        var one = (await Read())!;
        var two = (await Read(null, 2))!;
        check(one is { Count: 7, Items.Length: 5, Pages: 2 } && two.Items.Length == 2 &&
            one.Items.Concat(two.Items).Select(x => x.Name).Distinct().Count() == 7, "Страницы содержат дубли");
        students[0].IsBlocked = true;
        await db.SaveChangesAsync();
        check(await Read() is { Count: 6 } && await reviews.Save(id, first, 1, null, ct) == ReviewResult.Forbidden,
            "Заблокированный пользователь влияет на рейтинг");
        await author.Save(id, owner.Id, 0, draft with { Title = "Новое название" }, ct);
        await author.Publish(id, owner.Id, 1, true, ct);
        check(await Read(students[1].Id) is { Count: 6, Access: "ready" }, "При перепубликации исчезли оценки");
        await db.Courses.Where(c => c.Id == id).ExecuteUpdateAsync(s => s.SetProperty(c => c.BlockReason, "Проверка"));
        check(await Read() is null && await reviews.Save(id, students[1].Id, 1, null, ct) == ReviewResult.Missing, "Отзывы заблокированного курса доступны");
        await db.Courses.Where(c => c.Id == id).ExecuteUpdateAsync(s => s.SetProperty(c => c.BlockReason, (string?)null));
        await lessons.Archive(id, owner.Id, ct);
        check(await Read() is null && await reviews.Save(id, students[1].Id, 2, null, ct) == ReviewResult.Missing, "Отзывы архивного курса доступны");
        check(await repo.Delete(id, owner.Id, 1, ct) == true && !await db.CourseRatings.AnyAsync(r => r.CourseId == id), "У удалённого курса остались отзывы");
    }
}
