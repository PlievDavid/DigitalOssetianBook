using IronLanguage.Db;
using IronLanguage.Web.Services;
using Microsoft.AspNetCore.Mvc;

namespace IronLanguage.Web.Controllers;

public sealed record ListeningAnswerInput(int? OptionIndex);

[ApiController, AutoValidateAntiforgeryToken, Route("api/v1")]
public sealed class ListeningApiController(ICatalogRepository catalog, ListeningService listening, GuestLearningStore guests) : ControllerBase
{
    [HttpGet("listening")]
    public async Task<IActionResult> Catalog(CancellationToken ct)
    {
        var items = await catalog.Exercises("listening", ct);
        var credits = await catalog.ExerciseAttributions(items.Select(x => x.Id).ToArray(), ct);
        return Ok(items.Select(x =>
        {
            var credit = credits.GetValueOrDefault(("listening", x.Id));
            return new { x.Id, Question = x.RussianPrompt, x.AudioPath, credit.Author, credit.Dialect };
        }));
    }

    [HttpPost("listening/{id:guid}/attempts")]
    public async Task<IActionResult> Start(Guid id, CancellationToken ct)
    {
        try
        {
            if (User.UserId() is not Guid userId)
            {
                var guest = await listening.StartGuest(guests.Owner(HttpContext), id, ct);
                return guest is null ? NotFound() : Ok(new { card = guest.Value.Card, attemptId = guest.Value.Attempt.Id });
            }
            var result = await listening.Start(userId, id, ct);
            return result is null ? NotFound() : Ok(new { card = result.Value.Card, attemptId = result.Value.Attempt.Id });
        }
        catch (GuestCapacityException error) { return StatusCode(503, new { error = error.Message }); }
    }

    [TrackAchievements(AchievementSource.Exercises | AchievementSource.Activity)]
    [HttpPost("listening/attempts/{id:guid}/answer")]
    public async Task<IActionResult> Answer(Guid id, ListeningAnswerInput input, CancellationToken ct)
    {
        if (input.OptionIndex is not int option) return BadRequest(new { error = "Выберите один из вариантов ответа." });
        try
        {
            var result = User.UserId() is Guid userId
                ? await listening.Answer(userId, id, option, ct)
                : await listening.AnswerGuest(guests.Owner(HttpContext), id, option, ct);
            return result is null ? NotFound() : Ok(result);
        }
        catch (ArgumentException error) { return BadRequest(new { error = error.Message }); }
    }
}
