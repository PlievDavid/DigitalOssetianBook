using System.Text.Json;
using IronLanguage.Web.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace IronLanguage.Web.Controllers;

[Authorize(Roles = "Editor"), ApiController, AutoValidateAntiforgeryToken, Route("api/v1/editor/preview/play")]
public sealed class EditorPracticePreviewApiController(EditorPracticePreviews previews) : ControllerBase
{
    [HttpPost("{kind}/sessions/{id:guid}/check")]
    public async Task<IActionResult> Check(string kind, Guid id, JsonElement input, CancellationToken ct)
    {
        if (User.UserId() is not Guid owner) return Forbid();
        if (input.ValueKind != JsonValueKind.Object) return BadRequest();
        try
        {
            return await previews.Check(kind, owner, id, input, ct) is { } result
                ? Ok(result) : NotFound(new { error = "Предпросмотр истёк. Начните заново." });
        }
        catch (ArgumentException error) { return BadRequest(new { error = error.Message }); }
        catch (DialogueConflictException error) { return Conflict(new { error = error.Message }); }
        catch (JsonException) { return BadRequest(new { error = "Не удалось прочитать ответ." }); }
    }

    [HttpGet("dialogue/sessions/{id:guid}")]
    public async Task<IActionResult> DialogueSession(Guid id, CancellationToken ct)
    {
        if (User.UserId() is not Guid owner) return Forbid();
        return await previews.DialogueSession(owner, id, ct) is { } view ? Ok(view) : NotFound();
    }
}
