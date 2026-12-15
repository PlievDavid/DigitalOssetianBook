using System.Data.Common;
using IronLanguage.Db;
using IronLanguage.Web.Models;
using IronLanguage.Web.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace IronLanguage.Web.Controllers;

[Authorize, Route("support"), AutoValidateAntiforgeryToken]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class SupportController(ISupportRepository reports) : Controller
{
    [HttpGet("")]
    public async Task<IActionResult> Index(int page = 1, CancellationToken ct = default)
    {
        if (User.UserId() is not Guid owner) return Forbid();
        return View(new SupportIndex(new() { RequestId = Guid.NewGuid() }, await reports.Mine(owner, page, ct)));
    }

    [HttpPost("")]
    public async Task<IActionResult> Create([FromForm] SupportReportInput input, CancellationToken ct)
    {
        if (User.UserId() is not Guid owner) return Forbid();
        if (input.RequestId == Guid.Empty) return BadRequest();
        try
        {
            if (ModelState.IsValid)
            {
                var id = await reports.Create(owner, input.RequestId, input.Subject.Trim(), input.Message.Trim(), ct);
                if (id.HasValue)
                {
                    TempData["SupportSent"] = true;
                    return RedirectToAction(nameof(Details), new { id });
                }
                ModelState.AddModelError("", "Вы уже отправили обращение из этой формы. Чтобы отправить новое, подтвердите ещё раз.");
                input.RequestId = Guid.NewGuid();
            }
            Response.StatusCode = StatusCodes.Status400BadRequest;
            return View(nameof(Index), new SupportIndex(input, await reports.Mine(owner, 1, ct)));
        }
        catch (Exception error) when (!ct.IsCancellationRequested && error is DbException or TimeoutException)
        {
            // Render without the account layout: even the avatar lookup may be unavailable.
            Response.StatusCode = StatusCodes.Status503ServiceUnavailable;
            return View("~/Views/Shared/SupportRetry.cshtml", input);
        }
    }

    [HttpGet("{id:guid}")]
    public async Task<IActionResult> Details(Guid id, CancellationToken ct)
    {
        if (User.UserId() is not Guid owner) return Forbid();
        var report = await reports.FindMine(owner, id, ct);
        return report is null ? NotFound() : View(report);
    }
}
