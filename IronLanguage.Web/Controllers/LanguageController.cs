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
        Response.Cookies.Append(UiText.Cookie, language, new CookieOptions
        {
            Path = Request.PathBase.HasValue ? Request.PathBase.Value : "/",
            HttpOnly = true,
            Secure = Request.IsHttps,
            SameSite = SameSiteMode.Lax,
            MaxAge = TimeSpan.FromDays(365)
        });
        return LocalRedirect(Url.IsLocalUrl(returnUrl) ? returnUrl : "~/");
    }

    [HttpGet("os.js"), ResponseCache(Duration = 3600)]
    public ContentResult Labels() => Content(UiText.ClientScript, "text/javascript; charset=utf-8");
}
