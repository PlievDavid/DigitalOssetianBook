using System.ComponentModel.DataAnnotations;
using IronLanguage.Db;
using IronLanguage.Web.Models;
using Microsoft.EntityFrameworkCore;

internal static class SupportChecks
{
    internal static async Task Run(DbContextOptions<AdamDbContext> options, Guid owner, Guid other,
        Guid admin, Guid secondAdmin, Action<bool, string> check)
    {
        static bool Valid(SupportMessageInput input) =>
            Validator.TryValidateObject(input, new ValidationContext(input), [], validateAllProperties: true);

        var subject = new string('Ӕ', SupportReport.SubjectLimit);
        var message = new string('ӕ', SupportReport.MessageLimit - 2) + "\nӔ";
        check(Valid(new SupportReportInput { Subject = subject, Message = message.Replace("\n", "\r\n") }), "Не принята граничная длина с переносом");
        check(!Valid(new SupportReportInput { Subject = " ", Message = message }), "Принята пустая тема");
        check(!Valid(new SupportReportInput { Subject = subject + "!", Message = message }), "Принята длинная тема");
        check(!Valid(new SupportMessageInput { Message = "  " }), "Принят пустой ответ");
        check(!Valid(new SupportMessageInput { Message = message + "!" }), "Принят длинный ответ");

        await using var db = new AdamDbContext(options);
        await using var transaction = await db.Database.BeginTransactionAsync();
        var reports = new EfSupportRepository(db, TimeProvider.System);
        var key = Guid.NewGuid();
        var id = await reports.Create(owner, key, subject, message, default) ?? throw new Exception("Обращение не создано");
        check(await reports.Create(owner, key, subject, message, default) == id, "Повтор не открыл то же обращение");
        check(await reports.Create(owner, key, subject, "Другое сообщение", default) is null, "Изменённый повтор принят молча");
        check((await reports.Mine(owner, 1, default)).Rows.Count == 1, "Дублирование обращения");
        check((await reports.Mine(other, 1, default)).Rows.Count == 0, "В личном списке есть чужое обращение");
        check(await reports.FindMine(other, id, default) is null, "Нарушена изоляция переписки");
        check(await reports.Create(other, key, subject, message, default) is Guid otherId && otherId != id,
            "Номер формы не изолирован по пользователю");
        check((await reports.FindForAdmin(id, default))?.Message == message, "Текст изменился при сохранении");

        var replyKey = Guid.NewGuid();
        check(await reports.Reply(admin, id, replyKey, "Первый ответ", default) == ReplyResult.Saved, "Ответ не сохранён");
        check(await reports.Reply(admin, id, replyKey, "Первый ответ", default) == ReplyResult.Saved, "Ошибка при повторе ответа");
        check(await reports.Reply(admin, id, replyKey, "Новое уточнение", default) == ReplyResult.Changed, "Ответ был затёрт");
        check(await reports.Reply(secondAdmin, id, replyKey, "Уточнение", default) == ReplyResult.Saved, "Номер ответа не изолирован по администратору");
        var thread = await reports.FindMine(owner, id, default);
        check(thread?.Answers.Select(x => x.Message).SequenceEqual(["Первый ответ", "Уточнение"]) == true, "Потерян, продублирован или переставлен ответ");
        check((await reports.Mine(owner, 1, default)).Rows.Single().Answered, "В списке автора не появился ответ");
        check(await reports.FindMine(other, id, default) is null, "Ответ увидел другой пользователь");
        check((await reports.Inbox(1, pending: true, default)).Rows.All(x => x.Id != id), "Отвеченное обращение попало в очередь");
        for (var i = 0; i < 25; i++)
            await reports.Create(owner, Guid.NewGuid(), $"Тема {i}", "Сообщение", default);
        var first = await reports.Mine(owner, 1, default);
        var last = await reports.Mine(owner, 3, default);
        check(first.Rows.Count == 25 && last.Page == 2 && last.Rows.Single().Id == id, "Потеряно раннее обращение автора");
        check((await reports.Inbox(2, pending: true, default)).Rows.Count == 1, "Нет второй страницы обращений без ответа");
        await transaction.RollbackAsync();
    }
}
