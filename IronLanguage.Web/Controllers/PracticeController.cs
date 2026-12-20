using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using IronLanguage.Db;
using IronLanguage.Web.Services;

namespace IronLanguage.Web.Controllers;

public sealed class PracticeController : Controller
{
    [HttpGet("translate")]
    public IActionResult Translate() => View("Index", "translation");

    [Authorize, HttpGet("vocabulary")]
    public async Task<IActionResult> Vocabulary([FromServices] IWordReviewRepository review, [FromServices] TimeProvider clock, CancellationToken ct)
    {
        if (User.UserId() is not Guid owner) return Challenge();
        if (Request.Query.ContainsKey("status") || Request.Query.ContainsKey("search") ||
            Request.Query.ContainsKey("sort") || Request.Query.ContainsKey("page"))
            return Redirect("/vocabulary/all" + Request.QueryString);
        var week = await review.MasteryWeek(owner, DateOnly.FromDateTime(clock.GetUtcNow().UtcDateTime), ct);
        return View("WordsHome", week);
    }

    [Authorize, HttpGet("vocabulary/all")]
    public IActionResult AllWords() => View("Vocabulary");

    [Authorize, HttpGet("vocabulary/available")]
    public IActionResult AvailableWords() => View("VocabularyList", "available");

    [Authorize, HttpGet("word-practice")]
    public IActionResult WordPractice() => View("WordPractice");

    [HttpGet("books")]
    public IActionResult Books() => Redirect("/reading" + Request.QueryString);

    [HttpGet("reading")]
    public IActionResult Reading() => View();

    [HttpGet("dialogs")]
    public IActionResult Dialogs() => View();

    [HttpGet("matching")]
    public IActionResult Matching() => View();

    [HttpGet("picture")]
    public IActionResult Picture() => View();

    [HttpGet("grammar")]
    public IActionResult Grammar() => View();

    [HttpGet("grouping")]
    public IActionResult Grouping() => View();

    [HttpGet("listening")]
    public IActionResult Listening() => View();

    [HttpGet("choice")]
    public IActionResult Choice() => View();

    [HttpGet("game")]
    public IActionResult Game() => View();

    [Authorize, HttpGet("progress")]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public async Task<IActionResult> Progress([FromServices] AchievementService achievements, CancellationToken ct)
    {
        if (User.UserId() is not Guid owner) return Challenge();
        return View(await achievements.Page(owner, ct));
    }
}
