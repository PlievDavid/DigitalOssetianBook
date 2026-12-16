using IronLanguage.Web.Services;
using Microsoft.AspNetCore.Mvc;

namespace IronLanguage.Web.Controllers;

[Route("language")]
public sealed class LanguageController : Controller
{
    [HttpPost, ValidateAntiForgeryToken]
    public IActionResult Switch([FromForm] string language, [FromForm] string? returnUrl)
    {
        if (language is not ("ru" or "os")) return BadRequest();
        Remember(UiText.Cookie, language);
        return LocalRedirect(LocalUrl(returnUrl));
    }

    [HttpGet("settings")]
    public IActionResult Settings(string? returnUrl) => View(model: LocalUrl(returnUrl));

    [HttpPost("settings"), ValidateAntiForgeryToken]
    public IActionResult SaveSettings([FromForm] string language, [FromForm] string variant,
        [FromForm] string? returnUrl, [FromForm] string? tooltips)
    {
        if (language is not ("ru" or "os") || variant is null || !UiText.IsSupported(variant)
            || tooltips is not (null or "off" or "on" or "inline"))
            return BadRequest();
        Remember(UiText.Cookie, language);
        Remember(UiText.VariantCookie, variant);
        Remember(UiText.TooltipCookie, tooltips ?? "off");
        return LocalRedirect(LocalUrl(returnUrl));
    }

    // Public, cookie-independent cache entries: a different URL per dictionary.
    [HttpGet("os.js"), HttpGet("os/{variant}.js"), ResponseCache(Duration = 3600)]
    public IActionResult Labels([FromRoute] string? variant) =>
        UiText.ScriptFor(variant ?? UiText.DefaultVariant) is { } script
            ? Content(script, "text/javascript; charset=utf-8")
            : NotFound();

    private string LocalUrl(string? url) => Url.IsLocalUrl(url) ? url : Url.Content("~/");

    private void Remember(string name, string value) =>
        Response.Cookies.Append(name, value, new CookieOptions
        {
            Path = Request.PathBase.HasValue ? Request.PathBase.Value : "/",
            HttpOnly = true,
            Secure = Request.IsHttps,
            SameSite = SameSiteMode.Lax,
            MaxAge = TimeSpan.FromDays(365)
        });
}
