using System.Text.Json;
using IronLanguage.Db;
using IronLanguage.Web.Models;
using IronLanguage.Web.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;

namespace IronLanguage.Web.Controllers;

[Authorize(Roles = "Editor"), Route("editor")]
public sealed class EditorWorkflowController(IEditorRepository editor, ICatalogRepository catalog, DictionaryService dictionary, IWebHostEnvironment environment, ICurriculumRepository curriculum, ICourseMaterialRepository materials, GuestLearningStore previews, LearningService learning, EditorPracticePreviews practicePreviews, CourseTheoryMediaStore media) : Controller
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private static readonly string[] Kinds = ["word", "audio", "video", "translation", "listening", "choice", "grammar", "book", "dialogue", "matching", "picture", "grouping"];

    public override async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
    {
        if (context.ActionArguments.TryGetValue("id", out var argument) && argument is Guid id)
        {
            context.ActionArguments.TryGetValue("kind", out var kindArgument);
            var kind = kindArgument as string;
            if (kind is null && await editor.Revision(id, HttpContext.RequestAborted) is { } revision)
            {
                kind = revision.Kind;
                id = revision.ContentId;
            }
            if (kind is not null && EfCourseMaterialRepository.Supports(kind))
            {
                var access = await materials.Access(kind, id, HttpContext.RequestAborted);
                if (access?.OwnerId != User.UserId() && !(access?.OwnerId is null && User.IsInRole("Admin")))
                {
                    context.Result = NotFound();
                    return;
                }
                ViewData["MaterialAccess"] = access;
            }
        }
        await next();
    }

    [HttpPost("published/{kind}/{id:guid}/access"), ValidateAntiForgeryToken]
    public async Task<IActionResult> ConfigureAccess(string kind, Guid id, bool inCatalog, bool shared, Guid? courseId, Guid? lessonId, CancellationToken ct, Guid? blockId = null)
    {
        if (await editor.Material(kind, id, ct) is not { Published: true } ||
            !await materials.Configure(User.UserId()!.Value, kind, id, inCatalog, shared, ct)) return NotFound();
        return Redirect($"/editor/{kind}/{id}/preview{CourseEditorReturn.Query(courseId, lessonId, blockId)}");
    }

    private static string AutomaticTitle(EditorFormModel model)
    {
        // Keep the suggestion out of ModelState: a validation error must not freeze old input as a title.
        static IEnumerable<string> Rows(string text) =>
            text.Split(['\r', '\n'], StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries);
        static string First(string line) => line.Split('|', 2)[0].Trim();
        return model.Kind switch
        {
            "matching" => string.IsNullOrWhiteSpace(model.MatchingTitle)
                ? ExerciseHeading.Matching(Rows(model.PairsText).Select(First)) : model.MatchingTitle,
            "grouping" => string.IsNullOrWhiteSpace(model.GroupingTitle)
                ? ExerciseHeading.Grouping(Rows(model.GroupingGroupsText)) : model.GroupingTitle,
            "picture" => string.IsNullOrWhiteSpace(model.PictureTitle)
                ? ExerciseHeading.Picture(model.PictureMode) : model.PictureTitle,
            "grammar" => string.IsNullOrWhiteSpace(model.GrammarTitle)
                ? ExerciseHeading.Grammar(model.GrammarPrompt, model.GrammarBlank) : model.GrammarTitle,
            "dialogue" => string.IsNullOrWhiteSpace(model.DialogueTitle)
                ? ExerciseHeading.Dialogue(Rows(model.CharactersText).Select(First)
                    .Append(model.DialogueFormat == "comic" ? First(model.ComicPlayerText ?? "") : ""), model.DialogueFormat == "comic")
                : model.DialogueTitle,
            _ => throw new ArgumentException("Для этого вида задания заголовком служит само условие.")
        };
    }

    private Guid? CurrentOwner => (ViewData["MaterialAccess"] as CourseMaterialAccess)?.OwnerId;
    private string? CurrentDialect => (ViewData["MaterialAccess"] as CourseMaterialAccess)?.Dialect;

    // A form from before the selector existed omits Dialect. An explicit empty selection clears it.
    private void KeepMetadataWhenOmitted(EditorFormModel model, string payload, string? previous)
    {
        // An explicit blank requests an automatic title. An omitted field is not a rename.
        if (!Request.Form.ContainsKey(nameof(model.DialogueTitle)) && model.Kind == "dialogue")
            model.DialogueTitle = ExerciseHeading.Read(model.Kind, payload).Title ?? "";
        if (!Request.Form.ContainsKey(nameof(model.MatchingTitle)) && model.Kind == "matching")
            model.MatchingTitle = ExerciseHeading.Read(model.Kind, payload).Title ?? "";
        if (!Request.Form.ContainsKey(nameof(model.GroupingTitle)) && model.Kind == "grouping")
            model.GroupingTitle = ExerciseHeading.Read(model.Kind, payload).Title ?? "";
        if (!Request.Form.ContainsKey(nameof(model.PictureTitle)) && model.Kind == "picture")
            model.PictureTitle = ExerciseHeading.Read(model.Kind, payload).Title ?? "";
        if (!Request.Form.ContainsKey(nameof(model.GrammarTitle)) && model.Kind == "grammar")
            model.GrammarTitle = ExerciseHeading.Read(model.Kind, payload).Title ?? "";
        if (model.Kind is not ("word" or "book" or "picture") && !Request.Form.ContainsKey(nameof(model.ExerciseIllustrationsJson)))
            model.ExerciseIllustrationsJson = IllustrationMedia.Serialize(IllustrationMedia.FromPayload(payload));
        if (Request.Form.ContainsKey(nameof(model.Dialect))) return;
        model.Dialect = model.Kind == "dialogue"
            ? JsonSerializer.Deserialize<DialogueMaterial>(payload, JsonOptions)?.Dialect : previous;
    }

    [HttpGet("new/{kind}")]
    public IActionResult New(string kind, Guid? courseId, Guid? lessonId, Guid? blockId = null, string? format = null)
    {
        if (!Kinds.Contains(kind)) return NotFound();
        SetReturn(courseId, lessonId, blockId);
        var model = new EditorFormModel { Kind = kind };
        if (kind == "dialogue" && format == "comic")
        {
            // Offer two editable roles, never generated teaching content.
            var player = DialoguePortrait.Templates[0];
            var speaker = DialoguePortrait.Templates[1];
            model.DialogueFormat = "comic";
            model.ComicPlayerText = $"{player.Name} | #203f34 | {player.Id}";
            model.CharactersText = $"{speaker.Name} | #853f38 | {speaker.Id}";
        }
        return View("Form", model);
    }

    [HttpPost("new/{kind}"), ValidateAntiForgeryToken, RequestSizeLimit(12_000_000)]
    public async Task<IActionResult> New(string kind, EditorFormModel model, Guid? courseId, Guid? lessonId, CancellationToken ct, Guid? blockId = null)
    {
        if (!Kinds.Contains(kind)) return NotFound();
        SetReturn(courseId, lessonId, blockId);
        model.Kind = kind;
        var payload = await BuildPayload(model, null, null, ct);
        if (payload is null) return View("Form", model);
        var id = await editor.Create(kind, payload, ct, User.UserId(), model.Dialect);
        return Redirect($"/editor/{kind}/{id}/preview{CourseEditorReturn.Query(courseId, lessonId, blockId)}");
    }

    [HttpPost("illustration-media"), ValidateAntiForgeryToken, RequestSizeLimit(5_500_000)]
    public async Task<IActionResult> UploadIllustrationMedia(IFormFile? file, CancellationToken ct)
    {
        if (file is null || Path.GetExtension(file.FileName).ToLowerInvariant() is not (".png" or ".jpg" or ".jpeg" or ".webp"))
            return BadRequest(new { error = "Выберите PNG, JPEG или WebP." });
        try { return Json(new { file = await media.Upload(User.UserId()!.Value, file, ct) }); }
        catch (EndOfStreamException) { return BadRequest(new { error = "Файл загружен не полностью. Выберите его ещё раз." }); }
        catch (ArgumentException error) { return BadRequest(new { error = error.Message }); }
    }

    [HttpGet("draft/{kind}/{id:guid}")]
    public async Task<IActionResult> EditDraft(string kind, Guid id, Guid? courseId, Guid? lessonId, CancellationToken ct, Guid? blockId = null)
    {
        SetReturn(courseId, lessonId, blockId);
        var material = await editor.Material(kind, id, ct);
        return material is null || material.Published ? NotFound() : View("Form", EditorFormModel.FromPayload(kind, material.PayloadJson, id, dialect: CurrentDialect));
    }

    [HttpPost("draft/{kind}/{id:guid}"), ValidateAntiForgeryToken, RequestSizeLimit(12_000_000)]
    public async Task<IActionResult> EditDraft(string kind, Guid id, EditorFormModel model, Guid? courseId, Guid? lessonId, CancellationToken ct, Guid? blockId = null)
    {
        SetReturn(courseId, lessonId, blockId);
        var material = await editor.Material(kind, id, ct);
        if (material is null || material.Published) return NotFound();
        model.Kind = kind; model.ContentId = id;
        KeepMetadataWhenOmitted(model, material.PayloadJson, CurrentDialect);
        var audio = AudioPath(kind, material.PayloadJson);
        model.ExistingAudioPath = audio;
        var cover = CoverPath(kind, material.PayloadJson);
        model.ExistingCoverImagePath = cover;
        var payload = await BuildPayload(model, audio, cover, ct);
        if (payload is null) return View("Form", model);
        if (!await editor.UpdateDraft(kind, id, payload, ct, model.Dialect)) return Conflict();
        return Redirect($"/editor/{kind}/{id}/preview{CourseEditorReturn.Query(courseId, lessonId, blockId)}");
    }

    [HttpPost("published/{kind}/{id:guid}/revise"), ValidateAntiForgeryToken]
    public async Task<IActionResult> Revise(string kind, Guid id, Guid? courseId, Guid? lessonId, CancellationToken ct, Guid? blockId = null)
    {
        if (!Kinds.Contains(kind)) return NotFound();
        var revisionId = await editor.StartRevision(kind, id, User.UserId()!.Value, ct);
        return revisionId is null ? NotFound() : Redirect($"/editor/revisions/{revisionId}/edit{CourseEditorReturn.Query(courseId, lessonId, blockId)}");
    }

    [HttpPost("draft/{kind}/{id:guid}/delete"), ValidateAntiForgeryToken]
    public async Task<IActionResult> DeleteDraft(string kind, Guid id, CancellationToken ct) =>
        await editor.DeleteDraft(kind, id, ct) ? Redirect("/editor") : NotFound();

    [HttpPost("revisions/{id:guid}/delete"), ValidateAntiForgeryToken]
    public async Task<IActionResult> DeleteRevision(Guid id, CancellationToken ct) =>
        await editor.DeleteRevision(id, ct) ? Redirect("/editor") : NotFound();

    [HttpGet("published/{kind}/{id:guid}/usage")]
    public async Task<IActionResult> Usage(string kind, Guid id, CancellationToken ct)
    {
        if (!Kinds.Contains(kind) || await editor.Material(kind, id, ct) is not { Published: true }) return NotFound();
        var rows = await curriculum.MaterialUsage(kind, id, ct);
        ViewData["ArchiveUrl"] = $"/editor/published/{kind}/{id}/archive";
        ViewData["EditorId"] = User.UserId();
        return View(rows.Select(row => new CurriculumItem(row, CurriculumService.Parse(row))).ToArray());
    }

    [HttpPost("published/{kind}/{id:guid}/archive"), ValidateAntiForgeryToken]
    public async Task<IActionResult> Archive(string kind, Guid id, CancellationToken ct)
    {
        if (await editor.SetArchived(kind, id, true, ct)) return Redirect("/editor");
        return await Usage(kind, id, ct);
    }

    [HttpPost("archived/{kind}/{id:guid}/restore"), ValidateAntiForgeryToken]
    public async Task<IActionResult> Restore(string kind, Guid id, CancellationToken ct) =>
        await editor.SetArchived(kind, id, false, ct) ? Redirect("/editor") : NotFound();

    [HttpPost("archived/{kind}/{id:guid}/delete"), ValidateAntiForgeryToken]
    public async Task<IActionResult> DeleteArchived(string kind, Guid id, CancellationToken ct)
    {
        if (!Kinds.Contains(kind)) return NotFound();
        if (User.UserId() is not Guid editorId) return Forbid();
        var result = await editor.DeleteArchived(kind, id, editorId, User.IsInRole("Admin"), ct);
        if (result == ArchiveDeletionResult.Forbidden) return NotFound();
        TempData["ArchiveMessage"] = result switch
        {
            ArchiveDeletionResult.Deleted => "Материал удалён.",
            ArchiveDeletionResult.InUse => "Материал связан с другими материалами, курсом или прогрессом учеников и оставлен в архиве.",
            _ => "Этот материал уже недоступен для удаления из архива."
        };
        return Redirect("/editor#editor-archived");
    }

    [HttpGet("revisions/{id:guid}/edit")]
    public async Task<IActionResult> EditRevision(Guid id, Guid? courseId, Guid? lessonId, CancellationToken ct, Guid? blockId = null)
    {
        SetReturn(courseId, lessonId, blockId);
        var revision = await editor.Revision(id, ct);
        return revision is null || revision.Published ? NotFound() : View("Form", EditorFormModel.FromPayload(revision.Kind, revision.PayloadJson, revision.ContentId, id, revision.Dialect));
    }

    [HttpPost("revisions/{id:guid}/edit"), ValidateAntiForgeryToken, RequestSizeLimit(12_000_000)]
    public async Task<IActionResult> EditRevision(Guid id, EditorFormModel model, Guid? courseId, Guid? lessonId, CancellationToken ct, Guid? blockId = null)
    {
        SetReturn(courseId, lessonId, blockId);
        var revision = await editor.Revision(id, ct);
        if (revision is null || revision.Published) return NotFound();
        model.Kind = revision.Kind; model.ContentId = revision.ContentId; model.RevisionId = id;
        KeepMetadataWhenOmitted(model, revision.PayloadJson, revision.Dialect);
        var audio = AudioPath(revision.Kind, revision.PayloadJson);
        model.ExistingAudioPath = audio;
        var cover = CoverPath(revision.Kind, revision.PayloadJson);
        model.ExistingCoverImagePath = cover;
        var payload = await BuildPayload(model, audio, cover, ct);
        if (payload is null) return View("Form", model);
        if (!await editor.UpdateRevision(id, payload, ct, model.Dialect)) return Conflict();
        return Redirect($"/editor/revisions/{id}/preview{CourseEditorReturn.Query(courseId, lessonId, blockId)}");
    }

    [HttpGet("{kind}/{id:guid}/preview")]
    public async Task<IActionResult> Preview(string kind, Guid id, Guid? courseId, Guid? lessonId, CancellationToken ct, Guid? blockId = null)
    {
        SetReturn(courseId, lessonId, blockId);
        var material = await editor.Material(kind, id, ct);
        if (material?.McpCreatorId is Guid creator)
        {
            if (creator != User.UserId()) return NotFound();
            SetMcpReview(material.McpReviewNonce);
        }
        return material is null ? NotFound() : View("Preview", await PreviewModel(kind, id, null, material.Version, material.Published, false, material.PayloadJson, ct, CurrentDialect));
    }

    private void SetMcpReview(Guid? nonce)
    {
        ViewData["FromMcp"] = true;
        ViewData["McpReviewNonce"] = nonce;
        Response.Headers.CacheControl = "no-store";
    }

    [HttpGet("revisions/{id:guid}/preview")]
    public async Task<IActionResult> PreviewRevision(Guid id, Guid? courseId, Guid? lessonId, CancellationToken ct, Guid? blockId = null)
    {
        SetReturn(courseId, lessonId, blockId);
        var revision = await editor.Revision(id, ct);
        if (revision?.McpReviewNonce is Guid nonce)
        {
            if (revision.EditorId != User.UserId()) return NotFound();
            SetMcpReview(nonce);
        }
        return revision is null ? NotFound() : View("Preview", await PreviewModel(revision.Kind, revision.ContentId, id, revision.Version, revision.Published, revision.Published, revision.PayloadJson, ct, revision.Dialect));
    }

    [HttpPost("/api/v1/editor/preview/{kind}/{id:guid}/sessions"), ValidateAntiForgeryToken]
    public async Task<IActionResult> StartMaterialPreview(string kind, Guid id, CancellationToken ct)
    {
        if (!SupportsPreview(kind) || await editor.Material(kind, id, ct) is not { } material) return NotFound();
        return await StartPreview(kind, id, material.Version, material.PayloadJson, ct);
    }

    [HttpPost("/api/v1/editor/preview/revisions/{id:guid}/sessions"), ValidateAntiForgeryToken]
    public async Task<IActionResult> StartRevisionPreview(Guid id, CancellationToken ct)
    {
        if (await editor.Revision(id, ct) is not { } revision || !SupportsPreview(revision.Kind)) return NotFound();
        return await StartPreview(revision.Kind, revision.ContentId, revision.Version, revision.PayloadJson, ct);
    }

    private static bool SupportsPreview(string kind) =>
        kind is "matching" or "translation" or "audio" or "video" || EditorPracticePreviews.Supports(kind);

    private async Task<IActionResult> StartPreview(string kind, Guid id, int version, string payload, CancellationToken ct)
    {
        if (kind == "matching") return MatchingPreviewBoard(id, version, payload);
        if (User.UserId() is not Guid owner) return Forbid();
        if (EditorPracticePreviews.Supports(kind))
        {
            try
            {
                return await practicePreviews.Start(kind, id, version, payload, owner, ct) is { } board
                    ? Ok(board) : UnprocessableEntity(new { error = "Не удалось открыть материал." });
            }
            catch (GuestCapacityException)
            { return StatusCode(503, new { error = "Не удалось начать предпросмотр. Попробуйте позже." }); }
            catch (Exception error) when (error is JsonException or InvalidOperationException)
            { return UnprocessableEntity(new { error = "Не удалось открыть материал." }); }
        }
        var exercise = JsonSerializer.Deserialize<ExerciseMaterial>(payload, JsonOptions);
        if (exercise is null) return UnprocessableEntity(new { error = "Не удалось открыть материал." });
        if (kind == "video" && await media.PuzzleVideoError(owner, exercise.AudioPath, ct) is { } problem)
            return UnprocessableEntity(new { error = problem });
        var attempt = LearningService.CreateSnapshot(new Exercise
        {
            Id = id,
            Kind = kind,
            Version = version,
            RussianPrompt = exercise.RussianPrompt,
            OssetianAnswer = exercise.OssetianAnswer,
            TokensJson = JsonSerializer.Serialize(exercise.Tokens),
            AlternativesJson = JsonSerializer.Serialize(exercise.Alternatives),
            DistractorsJson = JsonSerializer.Serialize(exercise.Distractors ?? []),
            AudioPath = exercise.AudioPath,
            IllustrationsJson = JsonSerializer.Serialize(exercise.Illustrations, JsonOptions),
            Explanation = exercise.Explanation
        }, Guid.Empty);
        try { previews.Add(owner, attempt.Id, attempt); }
        catch (GuestCapacityException)
        { return StatusCode(503, new { error = "Не удалось начать предпросмотр. Попробуйте позже." }); }
        var card = await learning.SnapshotCard(kind, attempt, ct);
        if (kind == "video" && CourseTheoryMediaStore.IsPuzzleVideo(exercise.AudioPath))
            card = card with { AudioPath = $"/api/v1/author/theory-media/{exercise.AudioPath}" };
        return Ok(new { attemptId = attempt.Id, card });
    }

    [HttpPost("/api/v1/editor/preview/translation/sessions/{attemptId:guid}/answer"), ValidateAntiForgeryToken]
    public async Task<IActionResult> CheckTranslationPreview(Guid attemptId, [FromBody] AnswerInput? input, CancellationToken ct)
    {
        if (input?.TokenIndices is null || !ModelState.IsValid) return BadRequest();
        if (User.UserId() is not Guid owner) return Forbid();
        try
        {
            return await learning.AnswerGuest(owner, attemptId, input.TokenIndices, ct) is { } result
                ? Ok(result) : NotFound(new { error = "Предпросмотр истёк. Начните заново." });
        }
        catch (ArgumentException error) { return BadRequest(new { error = error.Message }); }
    }

    [HttpPost("/api/v1/editor/preview/matching/sessions/{sessionId:guid}/check"), ValidateAntiForgeryToken]
    public async Task<IActionResult> CheckMatchingPreview(Guid sessionId, [FromBody] MatchingCheckInput? input, CancellationToken ct)
    {
        if (input is null || !ModelState.IsValid) return BadRequest();
        if (User.UserId() is not Guid owner) return Forbid();
        var entry = previews.Find<MatchingPreviewAttempt>(owner, sessionId);
        if (entry is null) return NotFound(new { error = "Предпросмотр истёк. Начните заново." });
        await entry.Gate.WaitAsync(ct);
        try
        {
            return Ok(MatchingService.CheckState(entry.Value.State, input.LeftIndex, input.RightIndex));
        }
        catch (ArgumentException error) { return BadRequest(new { error = error.Message }); }
        finally { entry.Gate.Release(); }
    }

    private IActionResult MatchingPreviewBoard(Guid id, int version, string payload)
    {
        if (User.UserId() is not Guid owner) return Forbid();
        var matching = JsonSerializer.Deserialize<MatchingMaterial>(payload, JsonOptions);
        if (matching is null) return UnprocessableEntity(new { error = "Не удалось открыть материал." });
        var sessionId = Guid.NewGuid();
        var state = MatchingService.CreateState(id, version, matching);
        try { previews.Add(owner, sessionId, new MatchingPreviewAttempt(state)); }
        catch (GuestCapacityException)
        { return StatusCode(503, new { error = "Не удалось начать предпросмотр. Попробуйте позже." }); }
        return Ok(MatchingService.Board(sessionId, state, []));
    }

    private sealed record MatchingPreviewAttempt(MatchingService.MatchingState State);

    [HttpGet("history/{kind}/{id:guid}/{version:int}")]
    public async Task<IActionResult> History(string kind, Guid id, int version, CancellationToken ct)
    {
        var revision = (await editor.History(kind, id, ct)).SingleOrDefault(x => x.Version == version);
        return revision is null ? NotFound() : View("Preview", await PreviewModel(kind, id, revision.Id, version, true, true, revision.PayloadJson, ct, revision.Dialect));
    }

    [HttpPost("revisions/{id:guid}/publish"), ValidateAntiForgeryToken]
    public async Task<IActionResult> PublishRevision(Guid id, [FromForm] bool confirmReviewed, Guid? courseId, Guid? lessonId, CancellationToken ct, Guid? blockId = null, [FromForm] Guid? mcpReviewNonce = null)
    {
        SetReturn(courseId, lessonId, blockId);
        var revision = await editor.Revision(id, ct);
        if (revision is null || revision.Published) return NotFound();
        if (revision.McpReviewNonce is Guid nonce)
        {
            if (revision.EditorId != User.UserId()) return NotFound();
            if (!confirmReviewed) return BadRequest("Подтвердите проверку текста, ответов и прав на публикацию.");
            if (nonce != mcpReviewNonce) return Conflict("Откройте актуальный предпросмотр и проверьте новую версию.");
            SetMcpReview(nonce);
        }
        var model = await PreviewModel(revision.Kind, revision.ContentId, id, revision.Version, false, false, revision.PayloadJson, ct, revision.Dialect);
        if (!confirmReviewed) { model.Error = "Подтвердите проверку текста, перевода и прав на материал."; return View("Preview", model); }
        if (DialogueScript.NeedsChoices(model.Dialogue))
        { model.Error = DialogueScript.UpgradeMessage; return View("Preview", model); }
        if (model.Book is not null && BookTranslationReview.HasWarnings(model.Book))
        { model.Error = "Сначала исправьте отмеченные строки перевода."; return View("Preview", model); }
        if (revision.Kind is not ("word" or "book" or "picture") &&
            !media.ImagesAvailable(CurrentOwner, IllustrationMedia.FromPayload(revision.PayloadJson)))
        { model.Error = "Одна из иллюстраций недоступна. Замените её или удалите."; return View("Preview", model); }
        if (revision.Kind == "video" && await media.PuzzleVideoError(User.UserId()!.Value, model.Exercise?.AudioPath, ct) is { } problem)
        { model.Error = problem; return View("Preview", model); }
        if (!PublishedLinksValid(revision.Kind, revision.PayloadJson, model.Words.Keys.ToHashSet()))
        { model.Error = "Сначала опубликуйте связанные слова."; return View("Preview", model); }
        if (!await editor.PublishRevision(id, ct, User.UserId(), mcpReviewNonce))
        { model.Error = "Материал уже изменился. Откройте его заново перед публикацией."; return View("Preview", model); }
        return Redirect($"/editor/{revision.Kind}/{revision.ContentId}/preview{CourseEditorReturn.Query(courseId, lessonId, blockId)}");
    }

    private void SetReturn(Guid? courseId, Guid? lessonId, Guid? blockId)
    {
        ViewData["CourseBlockId"] = blockId;
        ViewData["CourseReturnUrl"] = CourseEditorReturn.Url(courseId, lessonId, blockId);
        ViewData["CourseReturnQuery"] = CourseEditorReturn.Query(courseId, lessonId, blockId);
    }

    private async Task<EditorPreviewModel> PreviewModel(string kind, Guid id, Guid? revisionId, int version, bool published, bool historical, string payload, CancellationToken ct, string? dialect)
    {
        var words = (await catalog.WordsByIds(LinkedWordIds(kind, payload), ct)).ToDictionary(x => x.Id);
        return new EditorPreviewModel
        {
            Kind = kind, ContentId = id, RevisionId = revisionId, Version = version, Published = published, Historical = historical, Dialect = dialect,
            Word = kind == "word" ? JsonSerializer.Deserialize<WordMaterial>(payload, JsonOptions) : null,
            Exercise = kind is "audio" or "video" or "translation" ? JsonSerializer.Deserialize<ExerciseMaterial>(payload, JsonOptions) : null,
            Listening = kind is ("listening" or "choice") ? JsonSerializer.Deserialize<ListeningMaterial>(payload, JsonOptions) : null,
            Book = kind == "book" ? JsonSerializer.Deserialize<BookMaterial>(payload, JsonOptions) : null,
            Dialogue = kind == "dialogue" ? JsonSerializer.Deserialize<DialogueMaterial>(payload, JsonOptions) : null,
            Matching = kind == "matching" ? JsonSerializer.Deserialize<MatchingMaterial>(payload, JsonOptions) : null,
            Picture = kind == "picture" ? JsonSerializer.Deserialize<PictureMaterial>(payload, JsonOptions) : null,
            Grammar = kind == "grammar" ? JsonSerializer.Deserialize<GrammarMaterial>(payload, JsonOptions) : null,
            Grouping = kind == "grouping" ? JsonSerializer.Deserialize<GroupingMaterial>(payload, JsonOptions) : null,
            History = await editor.History(kind, id, ct), Words = words
        };
    }

    private async Task<string?> BuildPayload(EditorFormModel model, string? originalAudioPath, string? originalCoverPath, CancellationToken ct)
    {
        ModelState.Clear();
        model.Ossetian ??= ""; model.Russian ??= ""; model.Example ??= ""; model.LiteraryTranslation ??= "";
        model.Authors ??= ""; model.Difficulty ??= "";
        model.RussianPrompt ??= ""; model.OssetianAnswer ??= ""; model.TokensText ??= "";
        model.AlternativesText ??= ""; model.DistractorsText ??= ""; model.TranslationDistractorsText ??= ""; model.ListeningOptionsText ??= "";
        model.Transcript ??= ""; model.Explanation ??= ""; model.WordIdsCsv ??= ""; model.ChaptersJson ??= "[]";
        model.DialogueTitle ??= ""; model.Dialect ??= ""; model.CharactersText ??= ""; model.LinesText ??= ""; model.TurnsText ??= "";
        model.MatchingTitle ??= ""; model.PairsText ??= "";
        model.PictureTitle ??= ""; model.PicturePath ??= ""; model.PictureWord ??= ""; model.PictureMode ??= "";
        model.PictureDistractor1 ??= ""; model.PictureDistractor2 ??= "";
        model.GroupingTitle ??= ""; model.GroupingGroupsText ??= ""; model.GroupingWordsText ??= "";
        var kind = model.Kind;
        if (!ExerciseDialects.Valid(model.Dialect))
        {
            ModelState.AddModelError(nameof(model.Dialect), "Выберите вариант осетинского из списка.");
            return null;
        }
        CleanOssetianText(kind, model);
        if (kind is "choice" or "translation" && EditorFormModel.HasLineBreak(model.RussianPrompt))
            ModelState.AddModelError(nameof(model.RussianPrompt), kind == "choice"
                ? "Запишите вопрос в одну строку." : "Запишите фразу на русском в одну строку.");
        var selectedIds = model.WordIdsCsv.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries)
            .Select(value => Guid.TryParse(value, out var id) ? id : Guid.Empty).Where(id => id != Guid.Empty).Distinct().ToArray();
        var publishedWords = (await catalog.WordsByIds(selectedIds, ct)).Select(word => word.Id).ToHashSet();
        if (model.Audio is { Length: > 0 } && (model.Audio.Length > 10_000_000 || Path.GetExtension(model.Audio.FileName).ToLowerInvariant() is not (".mp3" or ".ogg" or ".wav")))
            ModelState.AddModelError(nameof(model.Audio), "Выберите MP3, OGG или WAV до 10 МБ.");
        // Иллюстрации необязательны и общие для упражнений, кроме слов, произведений и «Картинки и слова».
        IllustrationMedia[] exerciseIllustrations = kind is "word" or "book" or "picture" ? [] : ExerciseIllustrations(model.ExerciseIllustrationsJson);
        string? payload = null;
        if (kind == "word")
        {
            if (string.IsNullOrWhiteSpace(model.Ossetian)) ModelState.AddModelError(nameof(model.Ossetian), "Укажите слово.");
            if (string.IsNullOrWhiteSpace(model.Russian)) ModelState.AddModelError(nameof(model.Russian), "Укажите перевод.");
            if (model.Ossetian.Length > 200 || model.Russian.Length > 200) ModelState.AddModelError("", "Слово и перевод должны быть короче 200 символов.");
            if (ModelState.IsValid)
            {
                var audio = model.Audio is { Length: > 0 } ? await SaveAudio(model.Audio, ct) : originalAudioPath;
                payload = JsonSerializer.Serialize(new WordMaterial(model.Ossetian.Trim(), model.Russian.Trim(), model.Example.Trim(), audio, model.ExampleRussian?.Trim()), JsonOptions);
            }
        }
        else if (kind is "audio" or "video" or "translation")
        {
            var puzzle = kind is "audio" or "video";
            var phrase = SplitWords(kind == "translation" ? model.OssetianAnswer : model.TokensText);
            var extra = kind == "translation"
                ? model.TranslationDistractorsText.Split(model.TranslationDistractorsText.Contains('\n') ? '\n' : ',',
                    StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries)
                : [];
            var tokens = extra.Length == 0 ? phrase : [.. phrase, .. extra];
            var wordIds = new List<Guid>();
            foreach (var value in model.WordIdsCsv.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries))
            {
                if (!Guid.TryParse(value, out var id) || !publishedWords.Contains(id)) ModelState.AddModelError(nameof(model.WordIdsCsv), "Выберите опубликованные слова из списка.");
                else wordIds.Add(id);
            }
            if (string.IsNullOrWhiteSpace(model.RussianPrompt))
                ModelState.AddModelError(nameof(model.RussianPrompt), puzzle ? "Укажите перевод предложения." : "Укажите фразу на русском.");
            if (puzzle && (tokens.Length is < 2 or > 30 || tokens.Any(x => x.Length > 80)))
                ModelState.AddModelError(nameof(model.TokensText), "Введите от 2 до 30 слов длиной до 80 символов.");
            if (kind == "translation" && (phrase.Length > 30 || phrase.Any(word => word.Length > 80)))
                ModelState.AddModelError(nameof(model.OssetianAnswer), "Во фразе может быть до 30 слов длиной до 80 символов.");
            if (kind == "translation" && phrase.Length is > 0 and <= 30 && (tokens.Length is < 2 or > 30 || extra.Any(word => word.Length > 80)))
                ModelState.AddModelError(nameof(model.TranslationDistractorsText), "Вместе со словами из фразы должно быть от 2 до 30 вариантов длиной до 80 символов.");
            string ossetianAnswer;
            string[] alternatives;
            string[][] distractors = [];
            if (puzzle)
            {
                // Для аудио- и видеопазлов ответ собирается из правильного предложения, варианты — из двух отвлекающих слов на шаг.
                var distractorLines = model.DistractorsText.Split('\n', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries);
                if (distractorLines.Length != tokens.Length)
                    ModelState.AddModelError(nameof(model.DistractorsText), "Добавьте строку с двумя отвлекающими словами для каждого слова предложения.");
                else
                {
                    var pairs = new List<string[]>();
                    for (var i = 0; i < distractorLines.Length; i++)
                    {
                        var parts = distractorLines[i].Split('|', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries);
                        if (parts.Length != 2 || parts.Any(x => x.Length > 80))
                            ModelState.AddModelError(nameof(model.DistractorsText), $"Строка {i + 1}: укажите два варианта через «|», каждый до 80 символов.");
                        else if (parts.Any(x => LearningService.Normalize(x) == LearningService.Normalize(tokens[i])))
                            ModelState.AddModelError(nameof(model.DistractorsText), $"Строка {i + 1}: отвлекающее слово не должно совпадать с правильным «{tokens[i]}».");
                        else if (LearningService.Normalize(parts[0]) == LearningService.Normalize(parts[1]))
                            ModelState.AddModelError(nameof(model.DistractorsText), $"Строка {i + 1}: два отвлекающих слова не должны совпадать.");
                        else pairs.Add(parts);
                    }
                    distractors = pairs.ToArray();
                }
                ossetianAnswer = string.Join(' ', tokens);
                alternatives = [];
                model.OssetianAnswer = ossetianAnswer;
            }
            else
            {
                alternatives = [];
                ossetianAnswer = model.OssetianAnswer;
                if (string.IsNullOrWhiteSpace(model.OssetianAnswer)) ModelState.AddModelError(nameof(model.OssetianAnswer), "Укажите фразу на осетинском.");
            }
            if (kind == "audio" && model.Audio is not { Length: > 0 } && string.IsNullOrEmpty(originalAudioPath))
                ModelState.AddModelError(nameof(model.Audio), "Для аудиопазла нужна запись.");
            if (kind == "video" && await media.PuzzleVideoError(User.UserId()!.Value, model.VideoFile, ct) is { } problem)
            {
                if (!CourseTheoryMediaStore.IsPuzzleVideo(model.VideoFile) || !media.Exists(User.UserId()!.Value, model.VideoFile!))
                    model.VideoFile = null;
                ModelState.AddModelError(nameof(model.VideoFile), problem);
            }
            if (ModelState.IsValid)
            {
                if (model.AutoLinkWords)
                {
                    var phraseWords = SplitWords(ossetianAnswer).Select(DictionaryWordKey)
                        .Where(key => key.Length > 0).ToHashSet(StringComparer.Ordinal);
                    var existing = (await catalog.Words(ct)).Where(word => phraseWords.Contains(DictionaryWordKey(word.Ossetian))).ToArray();
                    wordIds.AddRange(existing.Select(word => word.Id));
                    phraseWords.ExceptWith(existing.Select(word => DictionaryWordKey(word.Ossetian)));
                    foreach (var sense in await dictionary.UnambiguousSenses(phraseWords, ct))
                        if (await dictionary.EnsureSavedWord(sense, ct) is Guid wordId) wordIds.Add(wordId);
                }
                var recording = kind switch
                {
                    "audio" => model.Audio is { Length: > 0 } ? await SaveAudio(model.Audio, ct) : originalAudioPath,
                    "video" => model.VideoFile,
                    _ => null
                };
                payload = JsonSerializer.Serialize(new ExerciseMaterial(kind, model.RussianPrompt.Trim(), ossetianAnswer.Trim(), tokens,
                    alternatives, model.Explanation.Trim(), wordIds.Distinct().ToArray(), recording, distractors) { Illustrations = exerciseIllustrations }, JsonOptions);
            }
        }
        else if (kind is ("listening" or "choice"))
        {
            if (kind == "choice" && model.ListeningOptions.Any(EditorFormModel.HasLineBreak))
                ModelState.AddModelError(nameof(model.ListeningOptionsText), "Запишите каждый вариант в одну строку.");
            var options = model.ListeningOptions.Length > 0
                ? model.ListeningOptions.Select(x => x?.Trim() ?? "").ToArray()
                : model.ListeningOptionsText.Split('\n', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries);
            options = options.Select(OssetianText.FixAe).ToArray();
            model.ListeningOptions = options;
            if (string.IsNullOrWhiteSpace(model.RussianPrompt)) ModelState.AddModelError(nameof(model.RussianPrompt), "Укажите вопрос.");
            if (model.RussianPrompt.Length > 500) ModelState.AddModelError(nameof(model.RussianPrompt), "Вопрос должен быть короче 500 символов.");
            if (options.Length is < ListeningService.MinimumOptions or > ListeningService.MaximumOptions || options.Any(string.IsNullOrWhiteSpace))
                ModelState.AddModelError(nameof(model.ListeningOptionsText), "Добавьте от двух до восьми непустых вариантов.");
            if (options.Any(x => x.Length > 300)) ModelState.AddModelError(nameof(model.ListeningOptionsText), "Каждый вариант должен быть короче 300 символов.");
            if (options.Select(LearningService.Normalize).Distinct().Count() != options.Length)
                ModelState.AddModelError(nameof(model.ListeningOptionsText), "Варианты ответа не должны повторяться.");
            var correct = kind == "choice" ? model.CorrectOptions : [model.CorrectOption];
            if (correct.Length == 0 || correct.Distinct().Count() != correct.Length || correct.Any(i => i < 1 || i > options.Length))
                ModelState.AddModelError(nameof(model.CorrectOption), kind == "choice" ? "Отметьте хотя бы один правильный вариант." : "Отметьте один правильный вариант.");
            if (model.Transcript.Length > 5000) ModelState.AddModelError(nameof(model.Transcript), "Текст должен быть короче 5000 символов.");
            if (model.Explanation.Length > 1000) ModelState.AddModelError(nameof(model.Explanation), "Пояснение должно быть короче 1000 символов.");
            if (kind == "listening" && model.Audio is not { Length: > 0 } && string.IsNullOrEmpty(originalAudioPath))
                ModelState.AddModelError(nameof(model.Audio), "Для аудирования нужна запись.");
            if (ModelState.IsValid)
            {
                var audio = kind == "listening" ? (model.Audio is { Length: > 0 } ? await SaveAudio(model.Audio, ct) : originalAudioPath) : null;
                payload = JsonSerializer.Serialize(new ListeningMaterial(model.RussianPrompt.Trim(), options,
                    correct[0] - 1, kind == "choice" ? "" : model.Transcript.Trim(), model.Explanation.Trim(), audio,
                    kind == "choice" ? correct.Select(i => i - 1).Order().ToArray() : null) { Illustrations = exerciseIllustrations }, JsonOptions);
            }
        }
        else if (kind == "book")
        {
            model.TranslationReviewed = false;
            if (string.IsNullOrWhiteSpace(model.Russian)) ModelState.AddModelError(nameof(model.Russian), "Укажите название произведения.");
            if (string.IsNullOrWhiteSpace(model.Authors) || model.Authors.Length > 240) ModelState.AddModelError(nameof(model.Authors), "Укажите автора или авторов (до 240 символов).");
            if (model.Difficulty is not ("Начальный" or "Средний" or "Продвинутый")) ModelState.AddModelError(nameof(model.Difficulty), "Выберите уровень сложности.");
            if (string.IsNullOrWhiteSpace(model.Example) || model.Example.Length > 1000) ModelState.AddModelError(nameof(model.Example), "Добавьте описание до 1000 символов.");
            var coverDesign = new BookCoverDesign(model.CoverBackground, model.CoverTextColor, model.CoverAccent, model.CoverFont, model.CoverPattern, model.CoverPatternArea);
            if (!BookCoverDesign.IsValid(coverDesign))
                ModelState.AddModelError(nameof(model.CoverBackground), "Проверьте цвета и оформление обложки. Контраст названия и фона должен быть не ниже 4,5:1.");
            MaterialChapter[] chapters = [];
            try { chapters = JsonSerializer.Deserialize<MaterialChapter[]>(model.ChaptersJson, JsonOptions) ?? []; }
            catch (JsonException) { ModelState.AddModelError(nameof(model.ChaptersJson), "Не удалось прочитать разметку глав."); }
            chapters = OssetianText.FixAe(chapters);
            if (chapters.Length == 0 || chapters.Length > 100) ModelState.AddModelError(nameof(model.ChaptersJson), "Добавьте хотя бы одну главу.");
            if (chapters.Any(x => x.Id == Guid.Empty || x.Number < 1 || string.IsNullOrWhiteSpace(x.Title) || x.Tokens is null || x.Tokens.Length is < 1 or > 10000 || x.Tokens.All(t => string.IsNullOrWhiteSpace(t.Text))))
                ModelState.AddModelError(nameof(model.ChaptersJson), "У каждой главы должны быть название и текст.");
            if (chapters.Select(x => x.Id).Distinct().Count() != chapters.Length || chapters.Select(x => x.Number).Distinct().Count() != chapters.Length)
                ModelState.AddModelError(nameof(model.ChaptersJson), "Номера и идентификаторы глав не должны повторяться.");
            var tokensWithLinks = chapters.SelectMany(chapter => chapter.Tokens ?? []).ToArray();
            var bookWordIds = tokensWithLinks.Select(token => token.WordId).OfType<Guid>().Distinct().ToArray();
            var bookWords = await catalog.WordsByIds(bookWordIds, ct);
            if (tokensWithLinks.Any(token => token.Text is null) || bookWords.Count != bookWordIds.Length)
                ModelState.AddModelError(nameof(model.ChaptersJson), "Связанные слова должны быть опубликованы.");
            ReadingIllustration[] illustrations = [];
            try { illustrations = JsonSerializer.Deserialize<ReadingIllustration[]>(model.IllustrationsJson ?? "[]", JsonOptions) ?? []; }
            catch (JsonException) { ModelState.AddModelError(nameof(model.IllustrationsJson), "Не удалось прочитать список иллюстраций."); }
            if (ModelState.IsValid && !ReadingContent.ValidIllustrations(illustrations, chapters))
                ModelState.AddModelError(nameof(model.IllustrationsJson), "Проверьте главы и номера строк иллюстраций (не более 20). Пути картинок должны быть локальными.");
            if (model.InteriorImage is { Length: > 0 } interior &&
                (interior.Length > 5_000_000 || Path.GetExtension(interior.FileName).ToLowerInvariant() is not (".png" or ".jpg" or ".jpeg" or ".webp")))
                ModelState.AddModelError(nameof(model.InteriorImage), "Выберите PNG, JPEG или WebP до 5 МБ.");
            if (model.InteriorImage is { Length: > 0 } && ModelState.IsValid &&
                !ReadingContent.ValidIllustrations([new(model.IllustrationChapterId ?? Guid.Empty, model.IllustrationAfterLine,
                    "/media/books/00000000000000000000000000000000.png", model.IllustrationDescription ?? "")], chapters))
                ModelState.AddModelError(nameof(model.InteriorImage), "Выберите главу и номер строки для нового рисунка.");
            if (chapters.Any(chapter => (chapter.Translation?.Length ?? 0) > 50000))
                ModelState.AddModelError(nameof(model.ChaptersJson), "Перевод главы должен содержать не более 50 000 символов.");
            if (model.InteriorImage is { Length: > 0 } && illustrations.Length >= 20)
                ModelState.AddModelError(nameof(model.InteriorImage), "Можно добавить не более 20 иллюстраций.");
            if (ModelState.IsValid)
            {
                if (model.InteriorImage is { Length: > 0 })
                {
                    var imagePath = await SaveCover(model.InteriorImage, ct);
                    if (imagePath is null)
                    {
                        ModelState.AddModelError(nameof(model.InteriorImage), "Файл не является допустимым изображением.");
                        return null;
                    }
                    illustrations = [.. illustrations, new(model.IllustrationChapterId!.Value, model.IllustrationAfterLine,
                        imagePath, (model.IllustrationDescription ?? "").Trim())];
                }
                var prepared = await dictionary.Prepare(new BookMaterial(model.Russian.Trim(), model.Example.Trim(),
                    chapters.OrderBy(x => x.Number).ToArray(), model.LiteraryTranslation.Trim(), model.Authors.Trim(),
                    model.Difficulty, originalCoverPath, illustrations, model.TranslationReviewed, coverDesign), ct);
                payload = JsonSerializer.Serialize(prepared, JsonOptions);
            }
        }
        else if (kind == "dialogue")
        {
            var (material, errors) = DialogueScript.Parse(AutomaticTitle(model), model.Dialect, model.Level,
                model.CharactersText, model.LinesText, model.TurnsText, model.DialogueFormat, model.ComicPlayerText);
            foreach (var error in errors) ModelState.AddModelError("", error);
            if (material is not null && ModelState.IsValid) payload = JsonSerializer.Serialize(material with { Illustrations = exerciseIllustrations }, JsonOptions);
        }
        else if (kind == "matching")
        {
            var wordIds = new List<Guid>();
            foreach (var value in model.WordIdsCsv.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries))
            {
                if (!Guid.TryParse(value, out var id) || !publishedWords.Contains(id)) ModelState.AddModelError(nameof(model.WordIdsCsv), "Выберите опубликованные слова из списка.");
                else wordIds.Add(id);
            }
            var (material, errors) = MatchingScript.Parse(AutomaticTitle(model), model.PairsText, model.DistractorsText);
            foreach (var error in errors) ModelState.AddModelError("", error);
            if (material is not null && ModelState.IsValid) payload = JsonSerializer.Serialize(material with { WordIds = wordIds.Distinct().ToArray(), Illustrations = exerciseIllustrations }, JsonOptions);
        }
        else if (kind == "picture")
        {
            var wordIds = new List<Guid>();
            foreach (var value in model.WordIdsCsv.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries))
            {
                if (!Guid.TryParse(value, out var id) || !publishedWords.Contains(id)) ModelState.AddModelError(nameof(model.WordIdsCsv), "Выберите опубликованные слова из списка.");
                else wordIds.Add(id);
            }
            var path = (model.PicturePath ?? "").Trim();
            if (model.PictureImage is { Length: > 0 })
            {
                if (model.PictureImage.Length > 5_000_000 || Path.GetExtension(model.PictureImage.FileName).ToLowerInvariant() is not (".png" or ".jpg" or ".jpeg" or ".webp"))
                    ModelState.AddModelError(nameof(model.PictureImage), "Картинка: PNG, JPEG или WebP до 5 МБ.");
                else
                {
                    var savedPath = await SavePicture(model.PictureImage, ct);
                    if (savedPath is null) ModelState.AddModelError(nameof(model.PictureImage), "Файл не является допустимым изображением.");
                    else
                    {
                        // Сохранённый путь остаётся в модели, чтобы после ошибки валидации форма не теряла превью.
                        path = savedPath;
                    }
                }
            }
            var (material, errors) = PictureScript.Validate(AutomaticTitle(model), path, model.PictureWord, model.PictureMode,
                model.PictureMode == "choice" ? $"{model.PictureDistractor1}\n{model.PictureDistractor2}" : null);
            foreach (var error in errors) ModelState.AddModelError("", error);
            var caption = OssetianText.FixAe(model.PictureCaption ?? "").Trim();
            if (caption.Length > 400) ModelState.AddModelError(nameof(model.PictureCaption), "Подпись должна быть не длиннее 400 символов.");
            model.PicturePath = path;
            model.ExistingPicturePath = path.Length > 0 ? path : null;
            if (material is not null && ModelState.IsValid)
                payload = JsonSerializer.Serialize(material with { WordIds = wordIds.Distinct().ToArray(), Caption = caption.Length == 0 ? null : caption }, JsonOptions);
        }
        else if (kind == "grouping")
        {
            var wordIds = new List<Guid>();
            foreach (var value in model.WordIdsCsv.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries))
            {
                if (!Guid.TryParse(value, out var id) || !publishedWords.Contains(id)) ModelState.AddModelError(nameof(model.WordIdsCsv), "Выберите опубликованные слова из списка.");
                else wordIds.Add(id);
            }
            var (material, errors) = GroupingScript.Parse(AutomaticTitle(model), model.GroupingGroupsText, model.GroupingWordsText);
            foreach (var error in errors) ModelState.AddModelError("", error);
            if (material is not null && ModelState.IsValid)
                payload = JsonSerializer.Serialize(material with { WordIds = wordIds.Distinct().ToArray(), Illustrations = exerciseIllustrations }, JsonOptions);
        }
        else if (kind == "grammar")
        {
            var wordIds = new List<Guid>();
            foreach (var value in model.WordIdsCsv.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries))
            {
                if (!Guid.TryParse(value, out var id) || !publishedWords.Contains(id)) ModelState.AddModelError(nameof(model.WordIdsCsv), "Выберите опубликованные слова из списка.");
                else wordIds.Add(id);
            }
            var (material, errors) = GrammarScript.Validate(AutomaticTitle(model), model.GrammarPrompt, model.GrammarBlank,
                model.GrammarCorrect, model.GrammarRule,
                $"{model.GrammarDistractor1}\n{model.GrammarDistractor2}\n{model.GrammarDistractor3}");
            foreach (var error in errors) ModelState.AddModelError("", error);
            if (material is not null && ModelState.IsValid)
                payload = JsonSerializer.Serialize(material with { WordIds = wordIds.Distinct().ToArray(), Illustrations = exerciseIllustrations }, JsonOptions);
        }
        else return null;
        return payload;
    }

    /// <summary>Приводит латинские æ/Æ к осетинским ӕ/Ӕ в полях, где по-осетински пишет редактор.</summary>
    private static void CleanOssetianText(string kind, EditorFormModel model)
    {
        if (kind == "word")
        {
            model.Ossetian = OssetianText.FixAe(model.Ossetian);
            model.Example = OssetianText.FixAe(model.Example);
        }
        else if (kind is "audio" or "video" or "translation")
        {
            model.TokensText = OssetianText.FixAe(model.TokensText);
            model.OssetianAnswer = OssetianText.FixAe(model.OssetianAnswer);
            model.AlternativesText = OssetianText.FixAe(model.AlternativesText);
            model.TranslationDistractorsText = OssetianText.FixAe(model.TranslationDistractorsText);
            model.DistractorsText = OssetianText.FixAe(model.DistractorsText);
        }
        else if (kind == "dialogue")
        {
            model.DialogueTitle = OssetianText.FixAe(model.DialogueTitle);
            model.ComicPlayerText = OssetianText.FixAe(model.ComicPlayerText ?? "");
            model.CharactersText = OssetianText.FixAe(model.CharactersText);
            model.LinesText = OssetianText.FixAe(model.LinesText);
            model.TurnsText = OssetianText.FixAe(model.TurnsText);
        }
        else if (kind == "matching")
        {
            model.MatchingTitle = OssetianText.FixAe(model.MatchingTitle);
            model.PairsText = OssetianText.FixAe(model.PairsText);
            model.DistractorsText = OssetianText.FixAe(model.DistractorsText);
        }
        else if (kind == "picture")
        {
            model.PictureTitle = OssetianText.FixAe(model.PictureTitle);
            model.PictureWord = OssetianText.FixAe(model.PictureWord);
            model.PictureDistractor1 = OssetianText.FixAe(model.PictureDistractor1);
            model.PictureDistractor2 = OssetianText.FixAe(model.PictureDistractor2);
        }
        else if (kind == "grouping")
        {
            model.GroupingTitle = OssetianText.FixAe(model.GroupingTitle);
            model.GroupingGroupsText = OssetianText.FixAe(model.GroupingGroupsText);
            model.GroupingWordsText = OssetianText.FixAe(model.GroupingWordsText);
        }
        else if (kind == "grammar")
        {
            model.GrammarTitle = OssetianText.FixAe(model.GrammarTitle);
            model.GrammarPrompt = OssetianText.FixAe(model.GrammarPrompt);
            model.GrammarCorrect = OssetianText.FixAe(model.GrammarCorrect);
            model.GrammarRule = OssetianText.FixAe(model.GrammarRule);
            model.GrammarDistractor1 = OssetianText.FixAe(model.GrammarDistractor1);
            model.GrammarDistractor2 = OssetianText.FixAe(model.GrammarDistractor2);
            model.GrammarDistractor3 = OssetianText.FixAe(model.GrammarDistractor3);
        }
    }

    private static string? AudioPath(string kind, string payload)
    {
        return kind switch
        {
            "word" => JsonSerializer.Deserialize<WordMaterial>(payload, JsonOptions)?.AudioPath,
            "audio" => JsonSerializer.Deserialize<ExerciseMaterial>(payload, JsonOptions)?.AudioPath,
            "listening" => JsonSerializer.Deserialize<ListeningMaterial>(payload, JsonOptions)?.AudioPath,
            _ => null
        };
    }

    private static string? CoverPath(string kind, string payload) => kind == "book"
        ? JsonSerializer.Deserialize<BookMaterial>(payload, JsonOptions)?.CoverImagePath : null;

    private IllustrationMedia[] ExerciseIllustrations(string? json)
    {
        IllustrationMedia[] items;
        try { items = JsonSerializer.Deserialize<IllustrationMedia[]>(json ?? "[]", JsonOptions) ?? []; }
        catch (JsonException)
        {
            ModelState.AddModelError(nameof(EditorFormModel.ExerciseIllustrationsJson), "Не удалось прочитать список иллюстраций.");
            return [];
        }
        if (items.Length > 10)
        {
            ModelState.AddModelError(nameof(EditorFormModel.ExerciseIllustrationsJson), "Добавьте не больше 10 иллюстраций.");
            return [];
        }
        if (items.Length > 0 && ViewData.ContainsKey("MaterialAccess") && CurrentOwner is null)
        {
            ModelState.AddModelError(nameof(EditorFormModel.ExerciseIllustrationsJson), "У задания нет автора для хранения изображений.");
            return [];
        }
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var result = new List<IllustrationMedia>(items.Length);
        foreach (var item in items)
        {
            if (item is null || item.Alignment is not (null or "left" or "center" or "right"))
            {
                ModelState.AddModelError(nameof(EditorFormModel.ExerciseIllustrationsJson), "Проверьте список иллюстраций.");
                return [];
            }
            var file = item.File?.Trim() ?? "";
            var caption = (item.Caption ?? "").Trim();
            var alt = (item.Alt ?? "").Trim();
            var alignment = item.Alignment is "center" or "right" ? item.Alignment : "left";
            if (!CourseTheoryMediaStore.ValidName(file) || CourseTheoryMediaStore.IsVideo(file) || !seen.Add(file))
            {
                ModelState.AddModelError(nameof(EditorFormModel.ExerciseIllustrationsJson), "Проверьте файлы иллюстраций: нужны PNG, JPEG или WebP без повторов.");
                return [];
            }
            if (caption.Length > 300 || alt.Length > 300)
            {
                ModelState.AddModelError(nameof(EditorFormModel.ExerciseIllustrationsJson), "Подпись и описание иллюстрации должны быть короче 300 символов.");
                return [];
            }
            if (!media.Exists(User.UserId()!.Value, file))
            {
                ModelState.AddModelError(nameof(EditorFormModel.ExerciseIllustrationsJson), "Файл иллюстрации не найден. Загрузите его заново.");
                return [];
            }
            result.Add(new IllustrationMedia(file, caption, alt, alignment));
        }
        return result.ToArray();
    }

    private async Task<string?> SavePicture(IFormFile file, CancellationToken ct)
    {
        await using var input = file.OpenReadStream();
        await using var buffer = new MemoryStream();
        await input.CopyToAsync(buffer, ct);
        var bytes = buffer.ToArray();
        var extension = Path.GetExtension(file.FileName).ToLowerInvariant();
        var valid = extension switch
        {
            ".png" => bytes.Length >= 8 && bytes.AsSpan(0, 8).SequenceEqual(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 }),
            ".jpg" or ".jpeg" => bytes.Length >= 3 && bytes[0] == 255 && bytes[1] == 216 && bytes[2] == 255,
            ".webp" => bytes.Length >= 12 && System.Text.Encoding.ASCII.GetString(bytes, 0, 4) == "RIFF"
                && System.Text.Encoding.ASCII.GetString(bytes, 8, 4) == "WEBP",
            _ => false
        };
        if (!valid) return null;
        var folder = Path.Combine(environment.WebRootPath, "media", "pictures");
        Directory.CreateDirectory(folder);
        var name = Guid.NewGuid().ToString("N") + extension;
        await System.IO.File.WriteAllBytesAsync(Path.Combine(folder, name), bytes, ct);
        return "/media/pictures/" + name;
    }

    private async Task<string?> SaveCover(IFormFile cover, CancellationToken ct)
    {
        await using var input = cover.OpenReadStream();
        await using var buffer = new MemoryStream();
        await input.CopyToAsync(buffer, ct);
        var bytes = buffer.ToArray();
        var extension = Path.GetExtension(cover.FileName).ToLowerInvariant();
        var valid = extension switch
        {
            ".png" => bytes.Length >= 8 && bytes.AsSpan(0, 8).SequenceEqual(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 }),
            ".jpg" or ".jpeg" => bytes.Length >= 3 && bytes[0] == 255 && bytes[1] == 216 && bytes[2] == 255,
            ".webp" => bytes.Length >= 12 && System.Text.Encoding.ASCII.GetString(bytes, 0, 4) == "RIFF"
                && System.Text.Encoding.ASCII.GetString(bytes, 8, 4) == "WEBP",
            _ => false
        };
        if (!valid) return null;
        var folder = Path.Combine(environment.WebRootPath, "media", "books");
        Directory.CreateDirectory(folder);
        var name = Guid.NewGuid().ToString("N") + extension;
        await System.IO.File.WriteAllBytesAsync(Path.Combine(folder, name), bytes, ct);
        return "/media/books/" + name;
    }

    private static bool PublishedLinksValid(string kind, string payload, HashSet<Guid> words) =>
        LinkedWordIds(kind, payload).All(words.Contains);

    private static Guid[] LinkedWordIds(string kind, string payload) => kind switch
    {
        "audio" or "video" or "translation" => JsonSerializer.Deserialize<ExerciseMaterial>(payload, JsonOptions)?.WordIds ?? [],
        "book" => [.. (JsonSerializer.Deserialize<BookMaterial>(payload, JsonOptions)?.Chapters ?? [])
            .SelectMany(chapter => chapter.Tokens).Select(token => token.WordId).OfType<Guid>().Distinct()],
        "matching" => JsonSerializer.Deserialize<MatchingMaterial>(payload, JsonOptions)?.WordIds ?? [],
        "picture" => JsonSerializer.Deserialize<PictureMaterial>(payload, JsonOptions)?.WordIds ?? [],
        "grammar" => JsonSerializer.Deserialize<GrammarMaterial>(payload, JsonOptions)?.WordIds ?? [],
        "grouping" => JsonSerializer.Deserialize<GroupingMaterial>(payload, JsonOptions)?.WordIds ?? [],
        _ => []
    };

    private static string[] SplitWords(string text) =>
        text.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);

    private static string DictionaryWordKey(string text) =>
        OssetianText.FixAe(text).Trim().Trim('.', ',', '!', '?', ':', ';', '«', '»', '"', '(', ')', '…')
            .Replace("\u0301", "").Normalize().ToUpperInvariant();

    private async Task<string> SaveAudio(IFormFile audio, CancellationToken ct)
    {
        var folder = Path.Combine(environment.WebRootPath, "media");
        Directory.CreateDirectory(folder);
        var name = Guid.NewGuid().ToString("N") + Path.GetExtension(audio.FileName).ToLowerInvariant();
        await using var output = System.IO.File.Create(Path.Combine(folder, name));
        await audio.CopyToAsync(output, ct);
        return "/media/" + name;
    }
}
