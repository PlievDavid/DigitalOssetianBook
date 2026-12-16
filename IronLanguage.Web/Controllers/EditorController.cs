using System.Text.Json;
using IronLanguage.Db;
using IronLanguage.Web.Services;
using IronLanguage.Web.Services.Mcp;
using IronLanguage.Web.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace IronLanguage.Web.Controllers;

[Authorize(Roles = "Editor"), Route("editor")]
public sealed class EditorController(ICatalogRepository catalog, IEditorRepository editor, IWebHostEnvironment environment, ICourseMaterialRepository materials, CourseTheoryMediaStore media) : Controller
{
    [HttpGet("")]
    public async Task<IActionResult> Index([FromServices] McpEndpoint mcp, [FromServices] IMcpEditorKeyRepository keys,
        [FromServices] TimeProvider time, CancellationToken ct)
    {
        var user = User.UserId()!.Value;
        ViewData["CanConnectMcp"] = mcp.Origin is not null && await keys.CanIssue(user, time.GetUtcNow(), ct);
        var items = await editor.Items(ct);
        var owned = await materials.Editable(user, ct);
        return View(new EditorIndexModel(items.Where(x => !EfCourseMaterialRepository.Supports(x.Kind) || owned.Contains(x.Id)).ToList()));
    }

    [HttpPost("exercise"), ValidateAntiForgeryToken, RequestSizeLimit(12_000_000)]
    public async Task<IActionResult> Exercise(string kind, string russianPrompt, string ossetianAnswer, string tokens, string? alternatives, string? explanation, string? wordIds, IFormFile? audio, CancellationToken ct)
    {
        if (kind == "audio") return BadRequest("Аудиопазл создавайте в конструкторе: /editor/new/audio.");
        if (kind != "translation" || string.IsNullOrWhiteSpace(russianPrompt) || string.IsNullOrWhiteSpace(ossetianAnswer)) return BadRequest();
        var pieces = tokens.Split('\n', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries);
        if (pieces.Length < 2 || pieces.Length > 30 || pieces.Any(x => x.Length > 80)) return BadRequest("Укажите от 2 до 30 слов, каждое с новой строки.");
        // Поле «Другие допустимые ответы» убрано: параметр alternatives оставлен для совместимости и игнорируется.
        var linkedWords = (wordIds ?? "").Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries);
        if (linkedWords.Any(x => !Guid.TryParse(x, out _))) return BadRequest("Неверный идентификатор слова.");
        if (!CanAssemble(ossetianAnswer, pieces)) return BadRequest("Ответ должен собираться из указанных слов.");
        var audioPath = audio is null ? null : await SaveAudio(audio, ct);
        await catalog.AddExercise(new Exercise { Kind = kind, RussianPrompt = russianPrompt.Trim(), OssetianAnswer = ossetianAnswer.Trim(),
            TokensJson = JsonSerializer.Serialize(pieces), WordIdsJson = JsonSerializer.Serialize(linkedWords.Select(Guid.Parse)),
            AlternativesJson = "[]", Explanation = (explanation ?? "").Trim(), AudioPath = audioPath }, ct, User.UserId());
        return RedirectToAction(nameof(Index));
    }

    [HttpPost("word"), ValidateAntiForgeryToken, RequestSizeLimit(12_000_000)]
    public async Task<IActionResult> Word(string ossetian, string russian, string? example, IFormFile? audio, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(ossetian) || string.IsNullOrWhiteSpace(russian)) return BadRequest();
        var audioPath = audio is null ? null : await SaveAudio(audio, ct);
        if (audio is not null && audioPath is null) return BadRequest("Неверный аудиофайл.");
        await catalog.AddWord(new WordEntry { Ossetian = OssetianText.FixAe(ossetian.Trim()), Russian = russian.Trim(), Example = (example ?? "").Trim(), AudioPath = audioPath }, ct);
        return RedirectToAction(nameof(Index));
    }

    [HttpPost("book"), ValidateAntiForgeryToken]
    public async Task<IActionResult> Book(string title, string? description, string chapterTitle, string tokensJson, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(title) || string.IsNullOrWhiteSpace(chapterTitle)) return BadRequest();
        BookToken[]? tokens;
        try { tokens = JsonSerializer.Deserialize<BookToken[]>(tokensJson, new JsonSerializerOptions { PropertyNameCaseInsensitive = true }); }
        catch (JsonException) { return BadRequest("Неверный JSON главы."); }
        if (tokens is null || tokens.Length == 0 || tokens.Length > 10000 || tokens.Any(x => string.IsNullOrWhiteSpace(x.Text))) return BadRequest("Глава пуста или неверно размечена.");
        var book = new Book { Title = title.Trim(), Description = (description ?? "").Trim() };
        book.Chapters.Add(new BookChapter { Number = 1, Title = chapterTitle.Trim(), TokensJson = JsonSerializer.Serialize(tokens) });
        await catalog.AddBook(book, ct);
        return RedirectToAction(nameof(Index));
    }

    [HttpPost("book/{id:guid}/chapter"), ValidateAntiForgeryToken]
    public async Task<IActionResult> Chapter(Guid id, int number, string title, string tokensJson, CancellationToken ct)
    {
        if (number < 1 || string.IsNullOrWhiteSpace(title) || !ValidTokens(tokensJson)) return BadRequest();
        var draft = (await catalog.DraftBooks(ct)).SingleOrDefault(x => x.Id == id);
        if (draft is null) return NotFound();
        if (draft.Chapters.Any(x => x.Number == number)) return BadRequest("Номер главы уже занят.");
        var parsed = JsonSerializer.Deserialize<BookToken[]>(tokensJson, new JsonSerializerOptions { PropertyNameCaseInsensitive = true })!;
        if (!await catalog.AddChapter(new BookChapter { BookId = id, Number = number, Title = title.Trim(), TokensJson = JsonSerializer.Serialize(parsed) }, ct)) return NotFound();
        return RedirectToAction(nameof(Index));
    }

    [HttpPost("publish/{kind}/{id:guid}"), ValidateAntiForgeryToken]
    public async Task<IActionResult> Publish(string kind, Guid id, [FromForm] bool confirmReviewed, Guid? courseId, Guid? lessonId, CancellationToken ct, Guid? blockId = null, [FromForm] Guid? mcpReviewNonce = null)
    {
        if (!confirmReviewed) return BadRequest("Подтвердите проверку материала и прав на публикацию.");
        if (kind == "exercise") kind = (await catalog.Exercise(id, true, ct))?.Kind ?? kind;
        Guid? owner = null;
        if (EfCourseMaterialRepository.Supports(kind))
        {
            var access = await materials.Access(kind, id, ct);
            owner = access?.OwnerId;
            if (access?.OwnerId != User.UserId() && !(access?.OwnerId is null && User.IsInRole("Admin"))) return NotFound();
        }
        if (kind is "audio" or "video" or "translation" or "listening" or "choice")
        {
            var exercise = await catalog.Exercise(id, true, ct);
            if (exercise is null || exercise.Kind != kind || (kind is "audio" or "listening" && string.IsNullOrEmpty(exercise.AudioPath))) return BadRequest();
            if (!media.ImagesAvailable(owner, IllustrationMedia.Parse(exercise.IllustrationsJson)))
                return BadRequest("Одна из иллюстраций недоступна. Замените её или удалите.");
            if (kind == "video" && await media.PuzzleVideoError(User.UserId()!.Value, exercise.AudioPath, ct) is { } error)
                return BadRequest(error);
            if (kind is "listening" or "choice")
            {
                var options = JsonSerializer.Deserialize<string[]>(exercise.OptionsJson) ?? [];
                if (!ListeningService.IsValidOptions(options, exercise.CorrectOption))
                    return BadRequest("Проверьте вопрос, варианты ответа и выбранный правильный ответ.");
            }
            if (kind is "audio" or "video" or "translation")
            {
                var linkedIds = (JsonSerializer.Deserialize<Guid[]>(exercise.WordIdsJson) ?? []).Distinct().ToArray();
                if ((await catalog.WordsByIds(linkedIds, ct)).Count != linkedIds.Length)
                    return BadRequest("Сначала опубликуйте связанные слова.");
            }
        }
        else if (kind == "book")
        {
            var book = (await catalog.DraftBooks(ct)).SingleOrDefault(x => x.Id == id);
            if (book is null) return NotFound();
            if (book.Chapters.Count == 0 || book.Chapters.Any(x => !ValidTokens(x.TokensJson))) return BadRequest("Проверьте разметку глав.");
            if (book.LiteraryTranslation.Contains('⚠') || book.DraftTranslation.Contains('⚠') || book.Chapters.Any(chapter => chapter.Translation.Contains('⚠')))
                return BadRequest("Сначала исправьте отмеченные строки перевода.");
            var linkedIds = book.Chapters.SelectMany(chapter => JsonSerializer.Deserialize<BookToken[]>(chapter.TokensJson) ?? [])
                .Select(token => token.WordId).OfType<Guid>().Distinct().ToArray();
            if ((await catalog.WordsByIds(linkedIds, ct)).Count != linkedIds.Length)
                return BadRequest("Сначала опубликуйте слова, на которые ссылается текст.");
        }
        else if (kind is "word" or "dialogue" or "matching" or "picture" or "grammar" or "grouping")
        {
            if (await editor.Material(kind, id, ct) is not { Published: false } draft) return NotFound();
            if (kind is not ("word" or "picture") && !media.ImagesAvailable(owner, IllustrationMedia.FromPayload(draft.PayloadJson)))
                return BadRequest("Одна из иллюстраций недоступна. Замените её или удалите.");
            if (kind == "dialogue" && DialogueScript.NeedsChoices(
                JsonSerializer.Deserialize<DialogueMaterial>(draft.PayloadJson, CourseAuthoringService.JsonOptions)))
                return BadRequest(DialogueScript.UpgradeMessage);
        }
        else return NotFound();
        if (!await editor.PublishDraft(kind, id, User.UserId()!.Value, ct, mcpReviewNonce))
            return Conflict("Откройте актуальный предпросмотр и проверьте задание перед публикацией.");
        return Redirect($"/editor/{kind}/{id}/preview{CourseEditorReturn.Query(courseId, lessonId, blockId)}");
    }

    private static bool CanAssemble(string answer, string[] pieces)
    {
        var available = pieces.GroupBy(LearningService.Normalize).ToDictionary(x => x.Key, x => x.Count());
        foreach (var token in answer.Split(' ', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries).Select(LearningService.Normalize))
        {
            if (!available.TryGetValue(token, out var count) || count == 0) return false;
            available[token] = count - 1;
        }
        return true;
    }

    private static bool ValidTokens(string json)
    {
        try
        {
            var tokens = JsonSerializer.Deserialize<BookToken[]>(json, new JsonSerializerOptions { PropertyNameCaseInsensitive = true });
            return tokens is { Length: > 0 and <= 10000 } && tokens.Any(x => !string.IsNullOrWhiteSpace(x.Text)) && tokens.All(x => x.Text is not null);
        }
        catch (JsonException) { return false; }
    }

    private async Task<string?> SaveAudio(IFormFile audio, CancellationToken ct)
    {
        var extension = Path.GetExtension(audio.FileName).ToLowerInvariant();
        if (audio.Length == 0 || audio.Length > 10_000_000 || extension is not (".mp3" or ".ogg" or ".wav")) return null;
        var folder = Path.Combine(environment.WebRootPath, "media");
        Directory.CreateDirectory(folder);
        var name = Guid.NewGuid().ToString("N") + extension;
        await using var output = System.IO.File.Create(Path.Combine(folder, name));
        await audio.CopyToAsync(output, ct);
        return "/media/" + name;
    }
}
