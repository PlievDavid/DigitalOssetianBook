using IronLanguage.Web.Services;
using Microsoft.AspNetCore.Mvc;

namespace IronLanguage.Web.Controllers;

[AutoValidateAntiforgeryToken, ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class WordConnectController(WordConnectService service, GuestLearningStore guests) : Controller
{
    private Guid GuestOwner() => User.UserId() is null ? guests.Owner(HttpContext) : Guid.Empty;

    [HttpGet("games/word-connect")]
    public IActionResult Index() => View();

    [HttpGet("api/v1/word-connect")]
    public async Task<IActionResult> Levels(CancellationToken ct) =>
        Ok(await service.Levels(User.UserId(), GuestOwner(), ct));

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
