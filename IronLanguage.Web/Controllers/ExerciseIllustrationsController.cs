using IronLanguage.Db;
using IronLanguage.Web.Services;
using Microsoft.AspNetCore.Mvc;

namespace IronLanguage.Web.Controllers;

[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class ExerciseIllustrationsController(CourseTheoryMediaStore media, ICourseMaterialRepository materials,
    IProgressRepository progress, GuestLearningStore guests, ICatalogRepository catalog, CurriculumService curriculum) : Controller
{
    // Match the exact session snapshot, not an arbitrary filename or a newer draft.
    [HttpGet("api/v1/exercise-illustrations/{kind}/{session:guid}/{file}")]
    public async Task<IActionResult> Image(string kind, Guid session, string file, CancellationToken ct)
    {
        if (!CourseTheoryMediaStore.ValidName(file) || CourseTheoryMediaStore.IsVideo(file)) return NotFound();
        var user = User.UserId();
        var key = user ?? guests.Owner(HttpContext);
        Guid id;
        IllustrationMedia[]? images;
        switch (kind)
        {
            case "attempt":
                var attempt = user is Guid uid ? await progress.Attempt(uid, session, ct) : guests.Find<ExerciseAttempt>(key, session)?.Value;
                if (attempt is null || await catalog.Exercise(attempt.ExerciseId, ct: ct) is not { } exercise) return NotFound();
                // Course attempts require the version/visibility checks of LessonIllustration.
                // The old curriculum also sets LessonRunId, but uses the standalone player.
                if (attempt.LessonRunId is Guid lesson && await curriculum.Run(user, key, lesson, ct) is null) return NotFound();
                kind = exercise.Kind;
                id = exercise.Id;
                images = IllustrationMedia.Parse(attempt.IllustrationsJson);
                break;
            case "dialogue":
                var dialogue = user is Guid member ? await progress.Session(member, session, ct) : guests.Find<DialogueSession>(key, session)?.Value;
                if (dialogue is null || await catalog.Dialogue(dialogue.DialogueId, ct) is null) return NotFound();
                id = dialogue.DialogueId;
                images = IllustrationMedia.FromPayload(dialogue.ScriptJson);
                break;
            case "matching":
                if (guests.Find<MatchingService.MatchingState>(key, session)?.Value is not { } match ||
                    await catalog.Matching(match.MaterialId, ct) is null) return NotFound();
                id = match.MaterialId;
                images = match.Illustrations;
                break;
            case "grammar":
                if (guests.Find<GrammarService.GrammarState>(key, session)?.Value is not { } grammar ||
                    await catalog.Grammar(grammar.MaterialId, ct) is null) return NotFound();
                id = grammar.MaterialId;
                images = grammar.Illustrations;
                break;
            case "grouping":
                if (guests.Find<GroupingService.GroupingState>(key, session)?.Value is not { } grouping ||
                    await catalog.Grouping(grouping.MaterialId, ct) is null) return NotFound();
                id = grouping.MaterialId;
                images = grouping.Illustrations;
                break;
            default:
                return NotFound();
        }
        if (images?.Any(image => image?.File == file) != true ||
            await materials.Access(kind, id, ct) is not { OwnerId: Guid owner, InCatalog: true, Blocked: false } ||
            media.Open(owner, file) is not { } stream) return NotFound();
        Response.Headers.XContentTypeOptions = "nosniff";
        return File(stream, CourseTheoryMediaStore.ContentType(file));
    }
}
