using IronLanguage.Db;
using IronLanguage.Web.Services;
using IronLanguage.Web.Services.Mcp;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace IronLanguage.Web.Controllers;

public sealed record McpConnectionModel(string Endpoint, DateTimeOffset? ExpiresAt, string? NewKey = null);

[Authorize(Roles = "Editor"), Route("editor/mcp"), ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class McpKeysController(IMcpEditorKeyRepository keys, TimeProvider time, McpEndpoint endpoint) : Controller
{
    [HttpGet("")]
    public async Task<IActionResult> Index(CancellationToken ct)
    {
        if (endpoint.Origin is null || User.UserId() is not Guid owner) return NotFound();
        if (!await keys.CanIssue(owner, time.GetUtcNow(), ct)) return Forbid();
        var expires = await keys.Expiry(owner, ct);
        return View(new McpConnectionModel(endpoint.Origin + "/mcp", expires > time.GetUtcNow() ? expires : null));
    }

    [HttpPost("issue"), ValidateAntiForgeryToken]
    public async Task<IActionResult> Issue(CancellationToken ct)
    {
        if (endpoint.Origin is null || User.UserId() is not Guid owner) return NotFound();
        var now = time.GetUtcNow();
        var expires = now.AddDays(30);
        var token = McpKeyAuthentication.Generate();
        if (!await keys.Issue(owner, McpKeyAuthentication.Digest(token), now, expires, ct)) return Forbid();
        // Direct no-store response: never put credentials in the URL, cookies, or TempData.
        return View(nameof(Index), new McpConnectionModel(endpoint.Origin + "/mcp", expires, token));
    }

    [HttpPost("revoke"), ValidateAntiForgeryToken]
    public async Task<IActionResult> Revoke(CancellationToken ct)
    {
        if (endpoint.Origin is null || User.UserId() is not Guid owner) return NotFound();
        await keys.Revoke(owner, ct);
        return RedirectToAction(nameof(Index));
    }
}
