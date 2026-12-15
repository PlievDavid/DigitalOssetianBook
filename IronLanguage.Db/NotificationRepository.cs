using Microsoft.EntityFrameworkCore;

namespace IronLanguage.Db;

// The response itself is the durable event. The parent is its only recipient.
// Never copy the message, public name, or a stale course title into the inbox.
public sealed record CourseReplyNotice(long Id, long ParentId, Guid CourseId, Guid VersionId,
    Guid BlockId, Guid? MaterialId, DateTimeOffset CreatedAt, bool Unread);

public sealed record AwardNotice(long Id, string Code, DateTimeOffset CreatedAt, bool Unread);

public interface INotificationRepository
{
    Task<CourseReplyNotice[]> Replies(Guid user, bool unreadOnly, long? before, long? id, int limit, CancellationToken ct);
    Task<AwardNotice[]> Awards(Guid user, bool unreadOnly, long? before, long? id, int limit, CancellationToken ct);
    Task<int> MarkAwards(Guid user, long through, bool all, DateTimeOffset now, CancellationToken ct);
    Task<int> MarkRead(Guid user, long[] replies, DateTimeOffset now, CancellationToken ct);
    Task<Guid[]> OpenedLessons(Guid user, Guid course, CancellationToken ct);
}

public sealed class EfNotificationRepository(AdamDbContext db) : INotificationRepository
{
    // Do not infer access from the possession of a reply ID or from a session in an older publication.
    private IQueryable<CourseBlockComment> Inbox(Guid user) =>
        from reply in db.CourseBlockComments
        join parent in db.CourseBlockComments on reply.ParentId equals (long?)parent.Id
        join course in db.Courses on reply.CourseId equals course.Id
        where parent.UserId == user && reply.UserId != user && parent.ParentId == null &&
            parent.CourseId == reply.CourseId && parent.BlockId == reply.BlockId && parent.MaterialId == reply.MaterialId &&
            // As in the player, archiving closes new enrollments, not existing ones. Blocking closes both.
            course.BlockReason == null && course.PublishedVersionId != null &&
            db.CourseEnrollments.Any(e => e.UserId == user && e.CourseId == course.Id) &&
            (reply.MaterialId == null || !db.CourseMaterialAccesses.Any(a => a.MaterialId == reply.MaterialId && a.Blocked))
        select reply;

    public Task<CourseReplyNotice[]> Replies(Guid user, bool unreadOnly, long? before, long? id, int limit, CancellationToken ct)
    {
        var query = Inbox(user);
        if (unreadOnly) query = query.Where(r => r.ReadByParentAt == null);
        if (before is long cursor) query = query.Where(r => r.Id < cursor);
        if (id is long target) query = query.Where(r => r.Id == target);
        return (from reply in query
                join course in db.Courses on reply.CourseId equals course.Id
                orderby reply.Id descending
                select new CourseReplyNotice(reply.Id, reply.ParentId!.Value, reply.CourseId, course.PublishedVersionId!.Value,
                    reply.BlockId, reply.MaterialId, reply.CreatedAt, reply.ReadByParentAt == null))
            .Take(limit).ToArrayAsync(ct);
    }

    public Task<AwardNotice[]> Awards(Guid user, bool unreadOnly, long? before, long? id, int limit, CancellationToken ct)
    {
        var query = db.Achievements.Where(a => a.UserId == user && a.NoticeId != null);
        if (unreadOnly) query = query.Where(a => a.ReadAt == null);
        if (before is long cursor) query = query.Where(a => a.NoticeId < cursor);
        if (id is long target) query = query.Where(a => a.NoticeId == target);
        return query.OrderByDescending(a => a.NoticeId)
            .Select(a => new AwardNotice(a.NoticeId!.Value, a.Code, a.AwardedAt, a.ReadAt == null))
            .Take(limit).ToArrayAsync(ct);
    }

    public Task<int> MarkAwards(Guid user, long through, bool all, DateTimeOffset now, CancellationToken ct) =>
        db.Achievements.Where(a => a.UserId == user && a.NoticeId != null && a.ReadAt == null &&
            (all ? a.NoticeId <= through : a.NoticeId == through))
            .ExecuteUpdateAsync(setters => setters.SetProperty(a => a.ReadAt, now), ct);

    public Task<int> MarkRead(Guid user, long[] replies, DateTimeOffset now, CancellationToken ct) =>
        Inbox(user).Where(r => replies.Contains(r.Id) && r.ReadByParentAt == null)
            .ExecuteUpdateAsync(setters => setters.SetProperty(r => r.ReadByParentAt, now), ct);

    public Task<Guid[]> OpenedLessons(Guid user, Guid course, CancellationToken ct) =>
        db.CourseLessonSessions.Where(s => s.UserId == user && s.CourseId == course)
            .Select(s => s.LessonId).Distinct().ToArrayAsync(ct);
}
