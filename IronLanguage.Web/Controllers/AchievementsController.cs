using IronLanguage.Web.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace IronLanguage.Web.Controllers;

[Authorize, Route("achievements")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class AchievementsController(AchievementService achievements) : Controller
{
    [HttpGet("")]
    public async Task<IActionResult> Index(CancellationToken ct) =>
        View(await achievements.Page(User.UserId()!.Value, ct));
}
