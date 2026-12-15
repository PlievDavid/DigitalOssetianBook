using IronLanguage.Db;
using IronLanguage.Web.Services;
using Microsoft.AspNetCore.Mvc;

namespace IronLanguage.Web.Controllers;

public sealed record ChoiceAnswerInput(int[]? OptionIndices, int? OptionIndex = null);

[ApiController, AutoValidateAntiforgeryToken, Route("api/v1")]
public sealed class ChoiceApiController(ICatalogRepository catalog, ListeningService listening, GuestLearningStore guests) : ControllerBase
{
    [HttpGet("choice")]
    public async Task<IActionResult> Catalog(CancellationToken ct)
    {
        var items = await catalog.Exercises("choice", ct);
        var credits = await catalog.ExerciseAttributions(items.Select(x => x.Id).ToArray(), ct);
        return Ok(items.Select(x =>
        {
            var credit = credits.GetValueOrDefault(("choice", x.Id));
            return new { x.Id, Question = x.RussianPrompt, x.AudioPath, credit.Author, credit.Dialect };
        }));
    }

    [HttpPost("choice/{id:guid}/attempts")]
    public async Task<IActionResult> Start(Guid id, CancellationToken ct)
    {
        try
        {
            if (User.UserId() is not Guid userId)
            {
                var guest = await listening.StartGuest(guests.Owner(HttpContext), id, ct, "choice");
                return guest is null ? NotFound() : Ok(new { card = guest.Value.Card, attemptId = guest.Value.Attempt.Id });
            }
            var result = await listening.Start(userId, id, ct, "choice");
            return result is null ? NotFound() : Ok(new { card = result.Value.Card, attemptId = result.Value.Attempt.Id });
        }
        catch (GuestCapacityException error) { return StatusCode(503, new { error = error.Message }); }
    }

    [TrackAchievements(AchievementSource.Exercises | AchievementSource.Activity)]
    [HttpPost("choice/attempts/{id:guid}/answer")]
    public async Task<IActionResult> Answer(Guid id, ChoiceAnswerInput input, CancellationToken ct)
    {
        var indices = input.OptionIndices ?? (input.OptionIndex is int index ? [index] : []);
        try
        {
            var result = User.UserId() is Guid userId
                ? await listening.Answer(userId, id, indices, ct, "choice")
                : await listening.AnswerGuest(guests.Owner(HttpContext), id, indices, ct, "choice");
            return result is null ? NotFound() : Ok(result);
        }
        catch (ArgumentException error) { return BadRequest(new { error = error.Message }); }
    }
}
