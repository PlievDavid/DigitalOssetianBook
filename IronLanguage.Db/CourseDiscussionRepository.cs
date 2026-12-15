using Microsoft.EntityFrameworkCore;

namespace IronLanguage.Db;

public sealed class CourseBlockComment
{
    public const int MaxLength = 2000;
    public long Id { get; set; }
    public Guid CourseId { get; set; }
    public Guid BlockId { get; set; }
    public Guid? MaterialId { get; set; }
    public long? ParentId { get; set; }
    [System.Text.Json.Serialization.JsonIgnore] public DateTimeOffset? ReadByParentAt { get; set; }
    public Guid UserId { get; set; }
    public string Text { get; set; } = "";
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}

// Re-publishing the same block keeps its thread. Replacing the exercise in place does not.
public sealed record CourseDiscussion(Guid CourseId, Guid VersionId, Guid BlockId, Guid? MaterialId, Guid? Viewer);
public sealed record CourseComment(long Id, string Author, bool CourseAuthor, bool Mine, DateTimeOffset CreatedAt,
    string Text, long? ParentId, int ReplyCount);
public sealed record CourseCommentsPage(CourseComment[] Comments, bool HasMore);

public interface ICourseDiscussionRepository
{
    Task<CourseCommentsPage> Read(CourseDiscussion thread, long? before, CancellationToken ct, long? parentId = null, long? focusId = null);
    Task<bool> Post(CourseDiscussion thread, string text, CancellationToken ct, long? parentId = null);
    Task<bool> DeleteOwn(CourseDiscussion thread, long comment, CancellationToken ct);
}

public sealed class EfCourseDiscussionRepository(AdamDbContext db) : ICourseDiscussionRepository
{
    private const int PageSize = 20;

    private IQueryable<CourseBlockComment> Messages(CourseDiscussion thread) =>
        db.CourseBlockComments.Where(c => c.CourseId == thread.CourseId && c.BlockId == thread.BlockId && c.MaterialId == thread.MaterialId);

    public async Task<CourseCommentsPage> Read(CourseDiscussion thread, long? before, CancellationToken ct, long? parentId = null, long? focusId = null)
    {
        var scoped = Messages(thread);
        var messages = scoped.Where(c => c.ParentId == parentId);
        // An older notification target is pinned once, not repeated on subsequent cursor pages.
        if (before is long cursor) messages = messages.Where(c => c.Id < cursor && c.Id != focusId);
        var page = await (from message in messages
            join user in db.Users on message.UserId equals user.Id
            join course in db.Courses on message.CourseId equals course.Id
            orderby message.Id == focusId descending, message.Id descending
            select new CourseComment(message.Id,
                user.PublicName == null || user.PublicName.Trim() == "" || user.PublicName.Contains("@") ? "Участник" : user.PublicName,
                course.OwnerId == user.Id, user.Id == thread.Viewer, message.CreatedAt, message.Text, message.ParentId,
                message.ParentId == null ? scoped.Count(r => r.ParentId == message.Id) : 0))
            .Take(PageSize + 1).ToArrayAsync(ct);
        return new(page.Length > PageSize ? page[..PageSize] : page, page.Length > PageSize);
    }

    public async Task<bool> Post(CourseDiscussion thread, string text, CancellationToken ct, long? parentId = null)
    {
        if (thread.Viewer is not Guid user) return false;
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        // Do not race a deletion or a publication that replaced this block after the session check.
        await EfCourseRepository.Lock(db, thread.CourseId, ct, shared: true);
        if (!await db.Courses.AnyAsync(c => c.Id == thread.CourseId && c.PublishedVersionId == thread.VersionId &&
            c.BlockReason == null, ct)) return false;
        // One reply level. Validate inside the same course lock as removal, never by ID alone.
        if (parentId is long parent && !await Messages(thread).AnyAsync(c => c.Id == parent && c.ParentId == null, ct))
            return false;
        db.CourseBlockComments.Add(new CourseBlockComment
        {
            CourseId = thread.CourseId, BlockId = thread.BlockId, MaterialId = thread.MaterialId,
            ParentId = parentId, UserId = user, Text = text
        });
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return true;
    }

    public async Task<bool> DeleteOwn(CourseDiscussion thread, long comment, CancellationToken ct)
    {
        if (thread.Viewer is not Guid user) return false;
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await EfCourseRepository.Lock(db, thread.CourseId, ct);
        // ON DELETE SET NULL keeps other people's replies as independent messages.
        var removed = await Messages(thread).Where(c => c.Id == comment && c.UserId == user &&
            db.Courses.Any(course => course.Id == c.CourseId && course.PublishedVersionId == thread.VersionId &&
                course.BlockReason == null)).ExecuteDeleteAsync(ct);
        await tx.CommitAsync(ct);
        return removed == 1;
    }
}
