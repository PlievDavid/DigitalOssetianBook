using IronLanguage.Db;
using IronLanguage.Web.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace IronLanguage.Web.Controllers;

[ApiController, AutoValidateAntiforgeryToken]
[Route("api/v1/course-sessions/{id:guid}/blocks/{block:guid}/comments")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class CourseDiscussionsController(CourseLearningService learning, GuestLearningStore guests,
    ICourseDiscussionRepository comments) : ControllerBase
{
    private Task<CourseDiscussion?> Thread(Guid id, Guid block, CancellationToken ct) =>
        learning.Discussion(id, block, User.UserId(), guests.Owner(HttpContext), ct);

    [HttpGet]
    public async Task<IActionResult> Read(Guid id, Guid block, long? before, long? parentId, long? focusId, CancellationToken ct)
    {
        if (before is <= 0 || parentId is <= 0 || focusId is <= 0) return BadRequest();
        if (await Thread(id, block, ct) is not { } thread) return NotFound();
        var page = await comments.Read(thread, before, ct, parentId, focusId);
        return Ok(new { page.Comments, page.HasMore, canPost = thread.Viewer.HasValue });
    }

    [HttpPost("resume"), Authorize]
    public async Task<IActionResult> Resume(Guid id, Guid block, CancellationToken ct)
    {
        try
        {
            var session = await learning.ResumeDiscussion(id, block, User.UserId()!.Value, guests.Owner(HttpContext), ct);
            return session is Guid target ? Ok(new { id = target }) : NotFound();
        }
        catch (ArgumentException error) { return BadRequest(new { error = error.Message }); }
    }

    public sealed record Message(string? Text, long? ParentId = null);

    [HttpPost, Authorize, RequestSizeLimit(16_384)]
    public async Task<IActionResult> Post(Guid id, Guid block, Message input, CancellationToken ct)
    {
        if (await Thread(id, block, ct) is not { Viewer: not null } thread) return NotFound();
        var text = input.Text?.Trim();
        if (string.IsNullOrEmpty(text) || text.Length > CourseBlockComment.MaxLength || text.Contains('\0'))
            return BadRequest(new { error = $"Введите сообщение от 1 до {CourseBlockComment.MaxLength} символов." });
        if (!await comments.Post(thread, text, ct, input.ParentId)) return NotFound();
        return Ok(await comments.Read(thread, null, ct, input.ParentId));
    }

    [HttpDelete("{comment:long}"), Authorize]
    public async Task<IActionResult> Delete(Guid id, Guid block, long comment, CancellationToken ct)
    {
        if (await Thread(id, block, ct) is not { Viewer: not null } thread) return NotFound();
        return await comments.DeleteOwn(thread, comment, ct) ? NoContent() : NotFound();
    }
}
