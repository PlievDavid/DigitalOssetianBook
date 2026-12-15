using IronLanguage.Db;
using IronLanguage.Web.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace IronLanguage.Web.Controllers;

[ApiController, AutoValidateAntiforgeryToken, RequestSizeLimit(16_384)]
[Route("api/v1/courses/{course:guid}/reviews")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class CourseReviewsApiController(CourseReviewService reviews) : ControllerBase
{
    public sealed record ReviewInput(int Score, string? Text);
    public sealed record VisibilityInput(bool? Hidden, string? Reason);

    [HttpGet]
    public async Task<IActionResult> Read(Guid course, CancellationToken ct, int page = 1, bool hidden = false)
    {
        if (page < 1) return BadRequest(new { error = "Номер страницы должен быть положительным." });
        if (hidden && !User.IsInRole("Admin")) return Forbid();
        var result = await reviews.Read(course, User.UserId(), page, hidden, ct);
        return result is null ? NotFound() : Ok(result);
    }

    [HttpPut("mine"), Authorize]
    public Task<IActionResult> Save(Guid course, [FromBody] ReviewInput input, CancellationToken ct) =>
        Change(() => reviews.Save(course, User.UserId()!.Value, input.Score, input.Text, ct));

    [HttpDelete("mine"), Authorize]
    public Task<IActionResult> Delete(Guid course, CancellationToken ct) =>
        Change(() => reviews.Delete(course, User.UserId()!.Value, ct));

    [HttpPut("{reviewId:guid}/visibility"), Authorize(Roles = "Admin")]
    public Task<IActionResult> Visibility(Guid course, Guid reviewId, [FromBody] VisibilityInput input, CancellationToken ct) =>
        Change(() => input.Hidden is bool hidden
            ? reviews.Moderate(course, User.UserId()!.Value, reviewId, hidden, input.Reason, ct)
            : throw new ArgumentException("Укажите, нужно ли скрыть отзыв."));

    private async Task<IActionResult> Change(Func<Task<ReviewResult>> action)
    {
        try
        {
            return await action() switch
            {
                ReviewResult.Success => NoContent(),
                ReviewResult.Missing => NotFound(new { error = "Курс или отзыв недоступен." }),
                _ => StatusCode(403, new { error = "Оценить чужой курс можно после первого пройденного урока." })
            };
        }
        catch (ArgumentException e) { return BadRequest(new { error = e.Message }); }
    }
}
