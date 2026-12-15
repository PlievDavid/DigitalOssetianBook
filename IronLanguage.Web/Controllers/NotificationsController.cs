using IronLanguage.Web.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace IronLanguage.Web.Controllers;

[Authorize, AutoValidateAntiforgeryToken, Route("notifications")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class NotificationsController(NotificationService notifications, CourseLearningService learning,
    GuestLearningStore guests) : Controller
{
    [HttpGet("")]
    public async Task<IActionResult> Index(bool unread, long? before, long? beforeAward, CancellationToken ct)
    {
        if (before is <= 0 || beforeAward is <= 0 || !ModelState.IsValid) return BadRequest();
        var page = await notifications.Page(User.UserId()!.Value, unread, before, ct, beforeAward);
        ViewData["NotificationCount"] = page.Unread;
        return View(page);
    }

    [HttpGet("/api/v1/notifications/unread")]
    public async Task<IActionResult> Unread(CancellationToken ct) =>
        Ok(new { count = await notifications.Unread(User.UserId()!.Value, ct) });

    [HttpPost("{id:long}/read")]
    public async Task<IActionResult> Read(long id, [FromForm] bool unread, [FromForm] long? before, [FromForm] long? beforeAward, CancellationToken ct)
    {
        if (!await notifications.Mark(User.UserId()!.Value, id, ct)) return Unavailable();
        return RedirectToAction(nameof(Index), new { unread = unread ? true : (bool?)null, before, beforeAward });
    }

    [HttpPost("achievements/{id:long}/read")]
    public async Task<IActionResult> ReadAward(long id, [FromForm] bool unread, [FromForm] long? before,
        [FromForm] long? beforeAward, CancellationToken ct)
    {
        if (await notifications.MarkAward(User.UserId()!.Value, id, ct) is null) return NotFound();
        return RedirectToAction(nameof(Index), new { unread = unread ? true : (bool?)null, before, beforeAward });
    }

    [HttpPost("achievements/{id:long}/open")]
    public async Task<IActionResult> OpenAward(long id, CancellationToken ct)
    {
        if (await notifications.MarkAward(User.UserId()!.Value, id, ct) is not { } code) return NotFound();
        return LocalRedirect(AchievementCatalog.ByCode.ContainsKey(code) ? $"/achievements#achievement-{code}" : "/achievements");
    }

    [HttpPost("read-all")]
    public async Task<IActionResult> ReadAll([FromForm] long through, [FromForm] long throughAward, [FromForm] bool unread, CancellationToken ct)
    {
        if (!ModelState.IsValid || through < 0 || throughAward < 0 || through == 0 && throughAward == 0) return BadRequest();
        await notifications.MarkAll(User.UserId()!.Value, through, ct, throughAward);
        return RedirectToAction(nameof(Index), new { unread = unread ? true : (bool?)null });
    }

    [HttpPost("{id:long}/open")]
    public async Task<IActionResult> Open(long id, CancellationToken ct)
    {
        var user = User.UserId()!.Value;
        if (await notifications.Find(user, id, ct) is not { } item) return Unavailable();
        var source = item.Reply;
        var owner = guests.Owner(HttpContext);
        try
        {
            // Start checks enrollment, availability and prerequisites, and reuses only this user's own work.
            var session = await learning.Start(source.CourseId, item.LessonId, user, owner, ct);
            if (session?.VersionId != source.VersionId ||
                await learning.Discussion(session.Id, source.BlockId, user, owner, ct) is not { } thread ||
                thread.MaterialId != source.MaterialId || !await notifications.Mark(user, id, ct)) return Unavailable();
            return LocalRedirect($"/courses/sessions/{session.Id}?block={source.BlockId}&question={source.ParentId}&reply={source.Id}");
        }
        catch (ArgumentException) { return Unavailable(); }
    }

    private IActionResult Unavailable()
    {
        Response.StatusCode = StatusCodes.Status404NotFound;
        return View("Unavailable");
    }
}
