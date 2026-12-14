using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using IronLanguage.Db;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.Options;

namespace IronLanguage.Web.Services.Mcp;

public sealed record McpEndpoint(string? Origin)
{
    public static McpEndpoint Load(IConfiguration configuration, IWebHostEnvironment environment)
    {
        var value = configuration["Mcp:PublicOrigin"];
        if (string.IsNullOrWhiteSpace(value)) return new(Origin: null);
        if (!Uri.TryCreate(value, UriKind.Absolute, out var uri) || uri.AbsolutePath != "/" ||
            uri.Query.Length != 0 || uri.Fragment.Length != 0 || uri.UserInfo.Length != 0 ||
            !(uri.Scheme == "https" || (environment.IsDevelopment() && uri.IsLoopback && uri.Scheme == "http")))
            throw new InvalidOperationException("Mcp:PublicOrigin должен быть HTTPS-адресом сайта без пути. Локальный HTTP доступен только при разработке.");
        return new(uri.GetLeftPart(UriPartial.Authority));
    }
}

public sealed class McpKeyAuthentication(IOptionsMonitor<AuthenticationSchemeOptions> options, ILoggerFactory logger,
    UrlEncoder encoder, IMcpEditorKeyRepository keys, TimeProvider time)
    : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
{
    public const string SchemeName = "McpDrafts";
    private const string Prefix = "adam_mcp_";

    public static string Generate() => Prefix + WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(32));
    public static string Digest(string token) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));

    protected override async Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        var headers = Request.Headers.Authorization;
        if (headers.Count != 1 || headers[0] is not { } header ||
            !header.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase)) return AuthenticateResult.NoResult();
        var token = header[7..];
        if (token.Length != Prefix.Length + 43 || !token.StartsWith(Prefix, StringComparison.Ordinal) ||
            await keys.Authenticate(Digest(token), time.GetUtcNow(), Context.RequestAborted) is not Guid owner)
            return AuthenticateResult.Fail("Недействительный ключ черновиков.");

        // Do not issue an Editor role or a cookie. This identity only authorizes the MCP endpoint.
        var identity = new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, owner.ToString())], SchemeName);
        return AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(identity), SchemeName));
    }

    protected override Task HandleChallengeAsync(AuthenticationProperties properties)
    {
        Response.Headers.WWWAuthenticate = "Bearer";
        Response.StatusCode = StatusCodes.Status401Unauthorized;
        return Task.CompletedTask;
    }
}
