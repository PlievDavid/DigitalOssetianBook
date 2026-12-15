using System.Data.Common;
using IronLanguage.Db;
using IronLanguage.Web.Models;
using IronLanguage.Web.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace IronLanguage.Web.Areas.Admin.Controllers;

[Area("Admin"), Authorize(Roles = "Admin"), Route("admin/support"), AutoValidateAntiforgeryToken]
[TypeFilter(typeof(AdminExceptionFilter))]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class SupportController(ISupportRepository reports) : Controller
{
    [HttpGet("")]
    public async Task<IActionResult> Index(int page = 1, bool pending = false, CancellationToken ct = default) =>
        View(new SupportList(await reports.Inbox(page, pending, ct), Admin: true, Pending: pending));

    [HttpGet("{id:guid}")]
    public async Task<IActionResult> Details(Guid id, CancellationToken ct)
    {
        var report = await reports.FindForAdmin(id, ct);
        return report is null ? NotFound() : View(new SupportDetails(report, new() { RequestId = Guid.NewGuid() }));
    }

    [HttpPost("{id:guid}/reply")]
    public async Task<IActionResult> Reply([FromRoute] Guid id, [FromForm] SupportMessageInput input, CancellationToken ct)
    {
        if (User.UserId() is not Guid admin) return Forbid();
        if (input.RequestId == Guid.Empty) return BadRequest();
        try
        {
            if (ModelState.IsValid)
            {
                var result = await reports.Reply(admin, id, input.RequestId, input.Message.Trim(), ct);
                if (result == ReplyResult.Missing) return NotFound();
                if (result == ReplyResult.Saved)
                {
                    TempData["AdminSuccess"] = "Ответ отправлен. Автор увидит его в своих обращениях.";
                    var back = SupportReturn.From(Request.Query);
                    return RedirectToAction(nameof(Details), new { id, page = back.Page, pending = back.Pending });
                }
                ModelState.AddModelError("", "Вы уже ответили из этой формы. Чтобы отправить новый ответ, подтвердите ещё раз.");
                input.RequestId = Guid.NewGuid();
            }
            var report = await reports.FindForAdmin(id, ct);
            if (report is null) return NotFound();
            Response.StatusCode = StatusCodes.Status400BadRequest;
            return View(nameof(Details), new SupportDetails(report, input));
        }
        catch (Exception error) when (!ct.IsCancellationRequested && error is DbException or TimeoutException)
        {
            // Render without the account layout: even the avatar lookup may be unavailable.
            Response.StatusCode = StatusCodes.Status503ServiceUnavailable;
            return View("~/Views/Shared/SupportRetry.cshtml", input);
        }
    }
}
