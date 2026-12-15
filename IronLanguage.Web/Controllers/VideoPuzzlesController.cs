using IronLanguage.Db;
using IronLanguage.Web.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace IronLanguage.Web.Controllers;

[AutoValidateAntiforgeryToken]
public sealed class VideoPuzzlesController(CourseTheoryMediaStore media, ICourseMaterialRepository materials,
    IProgressRepository progress, GuestLearningStore guests, ICatalogRepository catalog) : Controller
{
    [HttpGet("video-puzzles")]
    public IActionResult Index() => View("~/Views/Practice/Index.cshtml", "video");

    [Authorize(Roles = "Editor"), HttpPost("api/v1/author/video-puzzles")]
    [RequestSizeLimit(CourseTheoryMediaStore.RequestLimit)]
    [RequestFormLimits(MultipartBodyLengthLimit = CourseTheoryMediaStore.RequestLimit)]
    public async Task<IActionResult> Upload(IFormFile? file, CancellationToken ct)
    {
        if (file is null || !CourseTheoryMediaStore.IsVideo(file.FileName.ToLowerInvariant()))
            return BadRequest(new { error = "Выберите видео в формате MP4 или WebM." });
        try { return Json(new { file = await media.Upload(User.UserId()!.Value, file, ct, forPuzzle: true) }); }
        catch (EndOfStreamException) { return BadRequest(new { error = "Файл загружен не полностью. Выберите его ещё раз." }); }
        catch (ArgumentException error) when (error.Message == CourseTheoryMediaStore.ProbeUnavailable)
        { return StatusCode(503, new { error = error.Message }); }
        catch (ArgumentException error) { return BadRequest(new { error = error.Message }); }
    }

    [Authorize(Roles = "Editor")]
    [HttpGet("api/v1/author/video-puzzles/{id:guid}"), HttpHead("api/v1/author/video-puzzles/{id:guid}")]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public async Task<IActionResult> LibraryVideo(Guid id, CancellationToken ct)
    {
        var exercise = await materials.Exercise(User.UserId()!.Value, "video", id, ct);
        return exercise is null ? NotFound() : await StreamVideo(id, exercise.AudioPath, ct);
    }

    [HttpGet("api/v1/attempts/{id:guid}/video"), HttpHead("api/v1/attempts/{id:guid}/video")]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public async Task<IActionResult> AttemptVideo(Guid id, CancellationToken ct)
    {
        var attempt = User.UserId() is Guid user ? await progress.Attempt(user, id, ct)
            : guests.Find<ExerciseAttempt>(guests.Owner(HttpContext), id)?.Value;
        if (attempt is null || attempt.LessonRunId is not null ||
            await catalog.Exercise(attempt.ExerciseId, ct: ct) is not { Kind: "video" }) return NotFound();
        // Keep playing the original clip if a newer revision was published mid-attempt.
        return await StreamVideo(attempt.ExerciseId, attempt.AudioPath, ct);
    }

    private async Task<IActionResult> StreamVideo(Guid id, string? file, CancellationToken ct)
    {
        if (!CourseTheoryMediaStore.IsPuzzleVideo(file) ||
            await materials.Access("video", id, ct) is not { OwnerId: Guid owner, Blocked: false } ||
            media.Open(owner, file!) is not { } stream) return NotFound();
        Response.Headers.XContentTypeOptions = "nosniff";
        return File(stream, CourseTheoryMediaStore.ContentType(file!), enableRangeProcessing: true);
    }
}
