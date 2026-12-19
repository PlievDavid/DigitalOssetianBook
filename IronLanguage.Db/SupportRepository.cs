using System.ComponentModel.DataAnnotations;
using Microsoft.EntityFrameworkCore;

namespace IronLanguage.Db;

public sealed class SupportReport
{
    public const int SubjectLimit = 120;
    public const int MessageLimit = 3000;

    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public Guid RequestId { get; set; }
    [MaxLength(SubjectLimit)] public string Subject { get; set; } = "";
    [MaxLength(MessageLimit)] public string Message { get; set; } = "";
    public DateTimeOffset CreatedAt { get; set; }
    public List<SupportReply> Replies { get; set; } = [];
}

public sealed class SupportReply
{
    public Guid Id { get; set; }
    public Guid ReportId { get; set; }
    public Guid? AdminId { get; set; }
    public Guid RequestId { get; set; }
    [MaxLength(SupportReport.MessageLimit)] public string Message { get; set; } = "";
    public DateTimeOffset CreatedAt { get; set; }
}

public sealed record SupportAuthor(Guid Id, string? Name)
{
    public string Label => string.IsNullOrWhiteSpace(Name) || Name.Contains('@') ? $"Пользователь {Id.ToString("N")[..8]}" : Name;
}
public sealed record SupportRow(Guid Id, string Subject, DateTimeOffset CreatedAt, bool Answered, SupportAuthor? Author = null);
public sealed record SupportPage(List<SupportRow> Rows, int Page, int Pages);
public sealed record SupportAnswer(string Message, DateTimeOffset CreatedAt);
public sealed record SupportThread(Guid Id, string Subject, string Message, DateTimeOffset CreatedAt, List<SupportAnswer> Answers, SupportAuthor? Author = null);
public enum ReplyResult { Saved, Missing, Changed }

public interface ISupportRepository
{
    Task<SupportPage> Mine(Guid userId, int page, CancellationToken ct);
    Task<SupportThread?> FindMine(Guid userId, Guid id, CancellationToken ct);
    Task<Guid?> Create(Guid userId, Guid requestId, string subject, string message, CancellationToken ct);
    Task<SupportPage> Inbox(int page, bool pending, CancellationToken ct);
    Task<SupportThread?> FindForAdmin(Guid id, CancellationToken ct);
    Task<ReplyResult> Reply(Guid adminId, Guid id, Guid requestId, string message, CancellationToken ct);
}

public sealed class EfSupportRepository(AdamDbContext db, TimeProvider clock) : ISupportRepository
{
    private IQueryable<SupportReport> OwnedBy(Guid userId) => db.SupportReports.Where(x => x.UserId == userId);

    public Task<SupportPage> Mine(Guid userId, int page, CancellationToken ct) =>
        List(OwnedBy(userId), page, ct);

    public Task<SupportThread?> FindMine(Guid userId, Guid id, CancellationToken ct) =>
        Details(OwnedBy(userId), id, ct);

    public Task<SupportPage> Inbox(int page, bool pending, CancellationToken ct) =>
        List(pending ? db.SupportReports.Where(x => !x.Replies.Any()) : db.SupportReports, page, ct, includeAuthor: true);

    public Task<SupportThread?> FindForAdmin(Guid id, CancellationToken ct) =>
        Details(db.SupportReports, id, ct, includeAuthor: true);

    private async Task<SupportPage> List(IQueryable<SupportReport> query, int page, CancellationToken ct, bool includeAuthor = false)
    {
        const int size = 25;
        var pages = Math.Max(1, (int)Math.Ceiling(await query.CountAsync(ct) / (double)size));
        page = Math.Clamp(page, 1, pages);
        var rows = await query.OrderByDescending(x => x.CreatedAt).ThenByDescending(x => x.Id)
            .Skip((page - 1) * size).Take(size)
            .Select(x => new SupportRow(x.Id, x.Subject, x.CreatedAt, x.Replies.Any(),
                includeAuthor ? new SupportAuthor(x.UserId, db.Users.Where(u => u.Id == x.UserId).Select(u => u.PublicName).FirstOrDefault()) : null))
            .ToListAsync(ct);
        return new(rows, page, pages);
    }

    private Task<SupportThread?> Details(IQueryable<SupportReport> query, Guid id, CancellationToken ct, bool includeAuthor = false) =>
        query.Where(x => x.Id == id).Select(x => new SupportThread(x.Id, x.Subject, x.Message, x.CreatedAt,
            x.Replies.OrderBy(r => r.CreatedAt).ThenBy(r => r.Id)
                .Select(r => new SupportAnswer(r.Message, r.CreatedAt)).ToList(),
            includeAuthor ? new SupportAuthor(x.UserId, db.Users.Where(u => u.Id == x.UserId).Select(u => u.PublicName).FirstOrDefault()) : null))
            .SingleOrDefaultAsync(ct);

    public async Task<Guid?> Create(Guid userId, Guid requestId, string subject, string message, CancellationToken ct)
    {
        var id = Guid.NewGuid();
        var inserted = await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO "SupportReports" ("Id", "UserId", "RequestId", "Subject", "Message", "CreatedAt")
            VALUES ({id}, {userId}, {requestId}, {subject}, {message}, {clock.GetUtcNow()})
            ON CONFLICT ("UserId", "RequestId") DO NOTHING
            """, ct);
        if (inserted == 1) return id;
        // An identical retry is a success. A changed form restored by Back needs a fresh submission.
        return await OwnedBy(userId).Where(x => x.RequestId == requestId && x.Subject == subject && x.Message == message)
            .Select(x => (Guid?)x.Id).SingleOrDefaultAsync(ct);
    }

    public async Task<ReplyResult> Reply(Guid adminId, Guid id, Guid requestId, string message, CancellationToken ct)
    {
        var inserted = await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO "SupportReplies" ("Id", "ReportId", "AdminId", "RequestId", "Message", "CreatedAt")
            SELECT {Guid.NewGuid()}, "Id", {adminId}, {requestId}, {message}, {clock.GetUtcNow()}
            FROM "SupportReports" WHERE "Id" = {id}
            ON CONFLICT ("ReportId", "AdminId", "RequestId") DO NOTHING
            """, ct);
        if (inserted == 1) return ReplyResult.Saved;
        var previous = await db.SupportReplies
            .Where(x => x.ReportId == id && x.AdminId == adminId && x.RequestId == requestId)
            .Select(x => x.Message).SingleOrDefaultAsync(ct);
        return previous is null ? ReplyResult.Missing : previous == message ? ReplyResult.Saved : ReplyResult.Changed;
    }
}
