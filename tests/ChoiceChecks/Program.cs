using IronLanguage.Db;
using IronLanguage.Web.Services;

await ChoiceChecks.Run(Guid.NewGuid());
Console.WriteLine("Choice checks passed.");

static class ChoiceChecks
{
    public static async Task Run(Guid userId)
    {
        var services = new TestEnvironment();
        var engine = new ListeningService(services.Catalog, services.Progress, services.Guests);
        var ct = CancellationToken.None;
        var choice = new Exercise { Kind = "choice", RussianPrompt = "Вопрос", OptionsJson = "[\"Первый\",\"Второй\"]",
            CorrectOption = 1, Transcript = "Текст", Explanation = "Пояснение", Published = true };
        var listening = new Exercise { Kind = "listening", RussianPrompt = "Запись", OptionsJson = "[\"Один\",\"Два\"]",
            AudioPath = "/media/check.mp3", Published = true };
        services.Catalog.Add(choice);
        services.Catalog.Add(listening);
        Require(await engine.Start(userId, choice.Id, ct) is null);
        Require(await engine.Start(userId, listening.Id, ct, "choice") is null);
        var start = Started(await engine.Start(userId, choice.Id, ct, "choice"));
        Require(start.Card.AudioPath is null && start.Card.Options.Length == 2);
        Require(await engine.Answer(userId, start.Attempt.Id, 1, ct) is null);
        var result = Answered(await engine.Answer(userId, start.Attempt.Id, 1, ct, "choice"));
        Require(result.Correct && result.Transcript == "Текст" && result.Explanation == "Пояснение");
        Require(Answered(await engine.Answer(userId, start.Attempt.Id, 0, ct, "choice")).AlreadySubmitted);
        Require(services.Progress.CompleteCalls == 1);

        var owner = Guid.NewGuid();
        Require(await engine.StartGuest(owner, choice.Id, ct) is null);
        Require(await engine.StartGuest(owner, listening.Id, ct, "choice") is null);
        var guest = Started(await engine.StartGuest(owner, choice.Id, ct, "choice"));
        Require(await engine.AnswerGuest(owner, guest.Attempt.Id, 1, ct) is null);
        Require(await engine.AnswerGuest(Guid.NewGuid(), guest.Attempt.Id, 1, ct, "choice") is null);
        Require(!Answered(await engine.AnswerGuest(owner, guest.Attempt.Id, 0, ct, "choice")).Correct);
        Require(services.Progress.CompleteCalls == 1);

        var coursePlayer = new LearningService(services.Catalog, services.Progress, services.Guests);
        var singleCourseAttempt = ListeningService.CreateSnapshot(choice, userId, "choice")!;
        singleCourseAttempt.TokensJson = singleCourseAttempt.OptionsJson;
        singleCourseAttempt.LessonRunId = Guid.NewGuid();
        await services.Progress.CreateAttempt(singleCourseAttempt, ct);
        var invalidRejected = false;
        try { await coursePlayer.Answer(userId, singleCourseAttempt.Id, [0, 1], ct, withinLesson: true); }
        catch (ArgumentException) { invalidRejected = true; }
        Require(invalidRejected && singleCourseAttempt.CompletedAt is null);
        Require((await coursePlayer.Answer(userId, singleCourseAttempt.Id, [1], ct, withinLesson: true))?.Correct == true);
        Require(singleCourseAttempt.DraftIndicesJson == "[1]");

        var multiple = new Exercise { Kind = "choice", RussianPrompt = "Отметьте верные варианты",
            OptionsJson = """["А","Б","В"]""", CorrectOption = 0, AlternativesJson = "[0,2]", Published = true };
        services.Catalog.Add(multiple);
        var partial = Started(await engine.StartGuest(owner, multiple.Id, ct, "choice"));
        Require(partial.Card.Multiple);
        Require(!Answered(await engine.AnswerGuest(owner, partial.Attempt.Id, [0], ct, "choice")).Correct);
        var exact = Started(await engine.Start(userId, multiple.Id, ct, "choice"));
        var matched = Answered(await engine.Answer(userId, exact.Attempt.Id, [2, 0], ct, "choice"));
        Require(matched.Correct && matched.CorrectOptions!.SequenceEqual(new[] { 0, 2 }));
        var extra = Started(await engine.StartGuest(owner, multiple.Id, ct, "choice"));
        Require(!Answered(await engine.AnswerGuest(owner, extra.Attempt.Id, [0, 1, 2], ct, "choice")).Correct);
    }

    private static void Require(bool expected)
    {
        if (!expected) throw new InvalidOperationException("Проверка выбора ответа не пройдена.");
    }

    private static (ListeningCard Card, ExerciseAttempt Attempt) Started((ListeningCard Card, ExerciseAttempt Attempt)? started) =>
        started ?? throw new InvalidOperationException("Попытка не началась.");

    private static ListeningAnswerResult Answered(ListeningAnswerResult? result) =>
        result ?? throw new InvalidOperationException("Ответ не принят.");
}
