using System.Threading.RateLimiting;
using IronLanguage.Db;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.RateLimiting;
using ModelContextProtocol;
using ModelContextProtocol.AspNetCore;

namespace IronLanguage.Web.Services.Mcp;

public static class McpRegistration
{
    public static void AddDraftMcp(this WebApplicationBuilder builder)
    {
        var endpoint = McpEndpoint.Load(builder.Configuration, builder.Environment);
        builder.Services.AddSingleton(endpoint);
        builder.Services.AddScoped<IMcpEditorKeyRepository, EfMcpEditorKeyRepository>();
        if (endpoint.Origin is null) return;

        builder.Services.AddAuthentication().AddScheme<AuthenticationSchemeOptions, McpKeyAuthentication>(
            McpKeyAuthentication.SchemeName, _ => { });
        builder.Services.AddAuthorizationBuilder().AddPolicy(McpKeyAuthentication.SchemeName, policy =>
            policy.AddAuthenticationSchemes(McpKeyAuthentication.SchemeName).RequireAuthenticatedUser());
        builder.Services.AddRateLimiter(options =>
        {
            options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            options.AddPolicy(McpKeyAuthentication.SchemeName, context =>
                RateLimitPartition.GetFixedWindowLimiter(context.User.UserId(), _ => new()
                {
                    PermitLimit = 60, Window = TimeSpan.FromMinutes(1)
                }));
        });
        builder.Services.AddMcpServer()
            .WithHttpTransport(options => options.SessionMode = HttpServerSessionMode.Stateless)
            .WithTools<ExerciseDraftTools>()
            .WithRequestFilters(filters => filters.AddCallToolFilter(next => (context, ct) =>
            {
                if (context.Params?.Arguments is { } arguments &&
                    arguments.Keys.Any(key => !ExerciseDraftTools.Allows(context.Params.Name, key)))
                    throw new McpException("Неизвестный параметр. Автора определяет ключ подключения.");
                return next(context, ct);
            }));
    }

    public static void UseDraftMcp(this WebApplication app)
    {
        var origin = app.Services.GetRequiredService<McpEndpoint>().Origin;
        if (origin is null) return;
        // Never redirect an insecure bearer request, or accept a browser origin other than our own.
        app.Use(async (context, next) =>
        {
            var request = context.Request;
            if (request.Path.StartsWithSegments("/mcp") || request.Path.StartsWithSegments("/editor/mcp"))
            {
                if (!string.Equals($"{request.Scheme}://{request.Host}", origin, StringComparison.OrdinalIgnoreCase) ||
                    (request.Headers.TryGetValue("Origin", out var supplied) &&
                     !string.Equals(supplied.ToString(), origin, StringComparison.OrdinalIgnoreCase)))
                {
                    context.Response.StatusCode = StatusCodes.Status403Forbidden;
                    return;
                }
                context.Response.Headers.CacheControl = "no-store";
                if (context.Features.Get<IHttpMaxRequestBodySizeFeature>() is { IsReadOnly: false } size)
                    size.MaxRequestBodySize = 64 * 1024;
            }
            await next();
        });
        app.MapMcp("/mcp").RequireAuthorization(McpKeyAuthentication.SchemeName)
            .RequireRateLimiting(McpKeyAuthentication.SchemeName);
    }
}
