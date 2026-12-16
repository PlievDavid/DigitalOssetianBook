using IronLanguage.Db;
using IronLanguage.Web.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace IronLanguage.Web.Controllers;

[AutoValidateAntiforgeryToken, ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class WordConnectController(WordConnectService service, GuestLearningStore guests, VocabularyTopicService vocabulary) : Controller
{
    private Guid GuestOwner() => User.UserId() is null ? guests.Owner(HttpContext) : Guid.Empty;

    [HttpGet("games/word-connect")]
    public IActionResult Index() => View();

    [HttpGet("api/v1/word-connect")]
    public async Task<IActionResult> Levels(CancellationToken ct) =>
        Ok(await service.Levels(User.UserId(), GuestOwner(), ct));

    [Authorize, HttpGet("api/v1/word-connect/{id:int}/{version:int}/vocabulary")]
    public async Task<IActionResult> Vocabulary(int id, int version, CancellationToken ct)
    {
        var owner = User.UserId()!.Value;
        var found = await service.FoundVocabulary(owner, id, version, ct);
        if (found is null) return NotFound();
        var saved = await vocabulary.SavedKeys(owner, found.Values.ToArray(), ct);
        return Ok(found.Where(pair => saved.Contains(pair.Value.Key)).Select(pair => pair.Key).ToArray());
    }

    [TrackAchievements(AchievementSource.Words)]
    [Authorize, HttpPost("api/v1/word-connect/{id:int}/{version:int}/vocabulary/{wordId:int}")]
    public async Task<IActionResult> SaveWord(int id, int version, int wordId, CancellationToken ct)
    {
        var owner = User.UserId()!.Value;
        var found = await service.FoundVocabulary(owner, id, version, ct);
        if (found is null || !found.TryGetValue(wordId, out var word)) return NotFound();
        try { return Ok(new { added = await vocabulary.AddSelection(owner, [word], ct) }); }
        catch (ArgumentException) { return Conflict(new { error = "Это слово пока недоступно." }); }
    }

    [HttpGet("api/v1/word-connect/{id:int}/{version:int}/hint")]
    public async Task<IActionResult> Hint(int id, int version, CancellationToken ct)
    {
        var result = await service.Hint(User.UserId(), GuestOwner(), id, version, ct);
        return result is null ? NotFound() : Ok(result);
    }

    [HttpPost("api/v1/word-connect/{id:int}/{version:int}/check"), RequestSizeLimit(1024)]
    public async Task<IActionResult> Check(int id, int version, [FromBody] int[]? tiles, CancellationToken ct)
    {
        if (!ModelState.IsValid || tiles is null) return BadRequest(new { error = "Выберите буквы на круге." });
        try
        {
            var result = await service.Check(User.UserId(), GuestOwner(), id, version, tiles, ct);
            return result is null ? NotFound() : Ok(result);
        }
        catch (ArgumentException error) { return BadRequest(new { error = error.Message }); }
        catch (GuestCapacityException error) { return StatusCode(503, new { error = error.Message }); }
    }
}
