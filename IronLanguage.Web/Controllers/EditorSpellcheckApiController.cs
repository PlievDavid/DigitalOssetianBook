using IronLanguage.Web.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace IronLanguage.Web.Controllers;

[Authorize(Roles = "Editor"), ApiController, AutoValidateAntiforgeryToken, Route("api/v1/editor/spellcheck")]
public sealed class EditorSpellcheckApiController(OssetianSpellChecker checker) : ControllerBase
{
    public sealed record SpellcheckRequest(string[]? Texts);

    [HttpPost]
    public ActionResult Check([FromBody] SpellcheckRequest? request)
    {
        var texts = request?.Texts ?? [];
        if (texts.Length > 200) return BadRequest(new { error = "Слишком много фрагментов для проверки." });
        if (texts.Sum(t => t?.Length ?? 0) > 100000) return BadRequest(new { error = "Текст для проверки слишком большой." });

        var issues = checker.CheckTexts(texts);
        var marks = texts.SelectMany((text, index) => checker.FindMarks(text)
            .Select(mark => new { text = index, start = mark.Start, length = mark.Length }));
        return Ok(new
        {
            issues = issues.Select(issue => new
            {
                word = issue.Word,
                suggestions = issue.Suggestions
            }),
            marks
        });
    }
}
