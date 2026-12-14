using Microsoft.EntityFrameworkCore;

namespace IronLanguage.Db;

public sealed class McpEditorKey
{
    public Guid EditorId { get; set; }
    public required string Digest { get; set; }
    public required string SecurityStamp { get; set; }
    public DateTimeOffset ExpiresAt { get; set; }
}

public interface IMcpEditorKeyRepository
{
    Task<bool> CanIssue(Guid editorId, DateTimeOffset now, CancellationToken ct);
    Task<Guid?> Authenticate(string digest, DateTimeOffset now, CancellationToken ct);
    Task<DateTimeOffset?> Expiry(Guid editorId, CancellationToken ct);
    Task<bool> Issue(Guid editorId, string digest, DateTimeOffset now, DateTimeOffset expiresAt, CancellationToken ct);
    Task Revoke(Guid editorId, CancellationToken ct);
}

public sealed class EfMcpEditorKeyRepository(AdamDbContext db) : IMcpEditorKeyRepository
{
    // An explicit Editor assignment is required. An administrator's inherited UI claim is insufficient.
    internal static IQueryable<UserAccount> ActiveEditors(AdamDbContext db, DateTimeOffset now) =>
        from user in db.Users
        join membership in db.UserRoles on user.Id equals membership.UserId
        join role in db.Roles on membership.RoleId equals role.Id
        where role.NormalizedName == "EDITOR" && !user.IsBlocked
            && (!user.LockoutEnabled || user.LockoutEnd == null || user.LockoutEnd <= now)
        select user;

    public Task<bool> CanIssue(Guid editorId, DateTimeOffset now, CancellationToken ct) =>
        ActiveEditors(db, now).AnyAsync(editor => editor.Id == editorId, ct);

    public Task<Guid?> Authenticate(string digest, DateTimeOffset now, CancellationToken ct) =>
        (from key in db.McpEditorKeys
         join editor in ActiveEditors(db, now) on key.EditorId equals editor.Id
         where key.Digest == digest && key.ExpiresAt > now && key.SecurityStamp == editor.SecurityStamp
         select (Guid?)editor.Id).SingleOrDefaultAsync(ct);

    public Task<DateTimeOffset?> Expiry(Guid editorId, CancellationToken ct) =>
        (from key in db.McpEditorKeys
         join editor in db.Users on key.EditorId equals editor.Id
         where key.EditorId == editorId && key.SecurityStamp == editor.SecurityStamp
         select (DateTimeOffset?)key.ExpiresAt).SingleOrDefaultAsync(ct);

    public async Task<bool> Issue(Guid editorId, string digest, DateTimeOffset now, DateTimeOffset expiresAt, CancellationToken ct)
    {
        var stamp = await ActiveEditors(db, now).Where(x => x.Id == editorId).Select(x => x.SecurityStamp).SingleOrDefaultAsync(ct);
        if (stamp is null) return false;
        // Simultaneous submissions may replace a key, but can never leave multiple live keys.
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO "McpEditorKeys" ("EditorId", "Digest", "SecurityStamp", "ExpiresAt")
            VALUES ({editorId}, {digest}, {stamp}, {expiresAt})
            ON CONFLICT ("EditorId") DO UPDATE SET "Digest" = EXCLUDED."Digest",
                "SecurityStamp" = EXCLUDED."SecurityStamp", "ExpiresAt" = EXCLUDED."ExpiresAt"
            """, ct);
        return true;
    }

    public async Task Revoke(Guid editorId, CancellationToken ct) =>
        await db.McpEditorKeys.Where(key => key.EditorId == editorId).ExecuteDeleteAsync(ct);
}
