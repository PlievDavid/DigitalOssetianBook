using System.Data.Common;
using IronLanguage.Db;
using System.Diagnostics;
using Microsoft.AspNetCore.Mvc;
using IronLanguage.Web.Models;

namespace IronLanguage.Web.Controllers;

public class HomeController(ICatalogRepository catalog, ILogger<HomeController> logger) : Controller
{
    public IActionResult Index() => View();

    [HttpGet("/settings/appearance")]
    public IActionResult Appearance() => View();

    [HttpGet("/exercises")]
    public async Task<IActionResult> Exercises(CancellationToken ct, string? q = null, string? dialect = null, int page = 1)
    {
        q = q?.Trim() ?? "";
        if (q.Length > 150 || page is < 1 or > 10000 || !ExerciseDialects.Valid(dialect) && dialect != "none")
            return BadRequest();
        var model = new ExerciseCatalogModel(q, dialect, page);
        try
        {
            if (model.Searching) return View(model with { Results = await catalog.FindExercises(q, dialect, page, ct) });
            return View(model with { Counts = await catalog.ExerciseCounts(ct) });
        }
        catch (Exception error) when (!ct.IsCancellationRequested && error is DbException or TimeoutException)
        {
            logger.LogWarning("Не удалось загрузить каталог заданий ({ErrorType}).", error.GetType().Name);
            return View(model);
        }
    }

    public IActionResult Illustrations() => View();

    public IActionResult Privacy()
    {
        return View();
    }

    [ResponseCache(Duration = 0, Location = ResponseCacheLocation.None, NoStore = true)]
    public IActionResult Error()
    {
        return View(new ErrorViewModel { RequestId = Activity.Current?.Id ?? HttpContext.TraceIdentifier });
    }
}
