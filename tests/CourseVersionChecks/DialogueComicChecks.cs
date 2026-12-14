using System.Text.Json;
using IronLanguage.Db;
using IronLanguage.Web.Models;
using IronLanguage.Web.Services;

internal static class DialogueComicChecks
{
    internal static async Task Run(AdamDbContext db, Action<bool, string> check)
    {
        const string npc = "Зарина | #203f34 | bob";
        const string player = "Алан | #275775 | waves";
        const string lines = "Зарина: Дӕ бон хорз!\nУченик:\nЗарина: Куыд дӕ?\nУченик:";
        const string turns = "2 | choice | Дӕ бон хорз | Фӕндараст; Дӕ бон хорз | 1 | нет\n4 | free | Бузныг | | 2 | нет";
        static DialogueMaterial? Parse(string? role, string cast = npc, string script = lines, string mode = "comic") =>
            DialogueScript.Parse("Знакомство", "Iron", 1, cast, script, turns, mode, role).Material;

        check(Parse(null) is null && Parse(player + "\n" + npc) is null, "У комикса должна быть ровно одна роль ученика");
        check(Parse(player, "") is null && Parse(player, script: "Ученик:\nУченик:") is null,
            "Комикс без реплик собеседника");
        check(Parse("зарина | #203f34 | waves") is null, "Две роли с одинаковыми именами");
        check(Parse("Герой | #203f34 | /file.svg") is null && Parse(player, "Зарина | #203f34 | unknown") is null,
            "Нельзя загружать произвольные образы");
        check(Parse(player, mode: "other") is null, "Неизвестный формат комикса");
        var json = CourseAuthoringService.JsonOptions;
        var chat = Parse(null, "Зарина | #203f34", mode: "chat")!;
        var oldScript = JsonSerializer.Serialize(chat, json);
        check(!oldScript.Contains("portrait") && !oldScript.Contains("player") &&
            EditorFormModel.FromPayload("dialogue", oldScript).DialogueFormat == "chat", "Старый чат сменил формат");

        var material = Parse(player)!;
        var content = JsonSerializer.Serialize(material, json);
        var form = EditorFormModel.FromPayload("dialogue", content);
        check(material.Player?.Id == DialogueScript.StudentId && form.ComicPlayerText == player &&
            form.CharactersText == npc && form.DialogueFormat == "comic", "Роли не пережили сохранение");
        var dialogue = new Dialogue { Title = material.Title, ScriptJson = content };
        var session = DialogueService.CreateSnapshot(dialogue, Guid.Empty);
        dialogue.ScriptJson = oldScript;
        var owner = Guid.NewGuid();
        using var store = new GuestLearningStore();
        store.Add(owner, session.Id, session);
        var service = new DialogueService(new EfCatalogRepository(db), new EfProgressRepository(db), store);
        var ct = CancellationToken.None;
        var view = (await service.GetGuestSession(owner, session.Id, ct))!;
        check(view.ComicCast is { Length: 2 } && view.ComicCast.All(actor => actor.Image?.StartsWith("/avatars/render?") == true)
            && view.Turn?.Kind == "choice" && view.Lines.Single().Name == "Зарина", "Изменение диалога повредило снимок комикса");
        check(await service.GetGuestSession(Guid.NewGuid(), session.Id, ct) is null, "Чужая гостевая сессия комикса");
        var bad = await service.AnswerGuest(owner, session.Id, new(2, "Фӕндараст", false), ct);
        check(bad is { Correct: false, Hint.CorrectIndex: 1, Turn.Attempts: 1 }, "Неверная подсказка для выбора");
        var good = await service.AnswerGuest(owner, session.Id, new(2, "Дӕ бон хорз!", false), ct);
        check(good is { Correct: true, Turn.Kind: "free" } && good.Lines.Select(x => x.Name).SequenceEqual(["Алан", "Зарина"]),
            "Неправильный переход от выбора к ручному ответу");
        var done = await service.AnswerGuest(owner, session.Id, new(4, "бузныг!", false), ct);
        check(done is { Finished: true, Summary.Turns: 2, Summary.Errors: 1 }, "Не засчитан ввод реплики");
        var repeated = await service.AnswerGuest(owner, session.Id, new(4, "бузныг!", false), ct);
        check(repeated is { Finished: true, Lines.Length: 0, Counters.Attempts: 3 }, "Повторная отправка изменила итоги");
    }
}
