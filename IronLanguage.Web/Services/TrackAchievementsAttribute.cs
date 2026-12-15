using IronLanguage.Db;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.Mvc.Infrastructure;

namespace IronLanguage.Web.Services;

// Attached only to learner mutations, after authentication and CSRF validation.
// The request supplies neither an award code nor a claimed achievement value.
[AttributeUsage(AttributeTargets.Method)]
public sealed class TrackAchievementsAttribute(AchievementSource source) : Attribute, IAsyncActionFilter
{
    public async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
    {
        var http = context.HttpContext;
        if (http.User.UserId() is not Guid user || !context.ModelState.IsValid)
        {
            await next();
            return;
        }

        var achievements = http.RequestServices.GetRequiredService<AchievementService>();
        var logger = http.RequestServices.GetRequiredService<ILogger<TrackAchievementsAttribute>>();
        bool prepared = false;
        try
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(http.RequestAborted);
            timeout.CancelAfter(TimeSpan.FromSeconds(5));
            // An editor preview and a guest session do not belong to an enrolled account.
            if (!source.HasFlag(AchievementSource.Courses) ||
                context.ActionArguments.TryGetValue("id", out var value) && value is Guid session &&
                await http.RequestServices.GetRequiredService<ICourseLearningRepository>().Session(user, session, timeout.Token) is not null)
            {
                await achievements.Prepare(user, source, timeout.Token);
                prepared = true;
            }
        }
        catch (Exception exception) when (!http.RequestAborted.IsCancellationRequested)
        {
            logger.LogWarning("Не удалось подготовить достижения ({ErrorType}). Занятие продолжается.", exception.GetType().Name);
        }

        var result = await next();
        if (!prepared || result.Exception != null || result.Canceled || result.Result is IStatusCodeActionResult { StatusCode: >= 400 }) return;
        try
        {
            // The learner's answer is already committed. A disconnected browser
            // must not lose the notification or cause the answer to be retried.
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
            if (await achievements.Confirm(user, source, timeout.Token) > 0 && !http.Response.HasStarted)
                http.Response.Headers["X-Adam-Inbox-Changed"] = "1";
        }
        catch (Exception exception) when (!http.RequestAborted.IsCancellationRequested)
        {
            // The persisted dirty mask is picked up by the next confirmed action.
            logger.LogWarning("Расчёт достижений отложен до следующего занятия ({ErrorType}).", exception.GetType().Name);
        }
    }
}
