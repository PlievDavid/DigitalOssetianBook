using Microsoft.EntityFrameworkCore;

namespace IronLanguage.Db;

public sealed class CourseBlockComment
{
    public const int MaxLength = 2000;
    public long Id { get; set; }
    public Guid CourseId { get; set; }
    public Guid BlockId { get; set; }
    public Guid UserId { get; set; }
    public string Text { get; set; } = "";
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}

// Version and viewer authorize a request. Only the course and permanent block ID identify the thread.
public sealed record CourseDiscussion(Guid CourseId, Guid VersionId, Guid BlockId, Guid? Viewer);
public sealed record CourseComment(long Id, string Author, bool CourseAuthor, bool Mine, DateTimeOffset CreatedAt, string Text);
public sealed record CourseCommentsPage(CourseComment[] Comments, bool HasMore);

public interface ICourseDiscussionRepository
{
    Task<CourseCommentsPage> Read(CourseDiscussion thread, long? before, CancellationToken ct);
    Task<bool> Post(CourseDiscussion thread, string text, CancellationToken ct);
    Task<bool> DeleteOwn(CourseDiscussion thread, long comment, CancellationToken ct);
}

public sealed class EfCourseDiscussionRepository(AdamDbContext db) : ICourseDiscussionRepository
{
    private const int PageSize = 20;

    private IQueryable<CourseBlockComment> Messages(CourseDiscussion thread) =>
        db.CourseBlockComments.Where(c => c.CourseId == thread.CourseId && c.BlockId == thread.BlockId);

    public async Task<CourseCommentsPage> Read(CourseDiscussion thread, long? before, CancellationToken ct)
    {
        var messages = Messages(thread);
        if (before is long cursor) messages = messages.Where(c => c.Id < cursor);
        var page = await (from message in messages
            join user in db.Users on message.UserId equals user.Id
            join course in db.Courses on message.CourseId equals course.Id
            orderby message.Id descending
            select new CourseComment(message.Id,
                user.PublicName == null || user.PublicName.Trim() == "" || user.PublicName.Contains("@") ? "Участник" : user.PublicName,
                course.OwnerId == user.Id, user.Id == thread.Viewer, message.CreatedAt, message.Text))
            .Take(PageSize + 1).ToArrayAsync(ct);
        return new(page.Length > PageSize ? page[..PageSize] : page, page.Length > PageSize);
    }

    public async Task<bool> Post(CourseDiscussion thread, string text, CancellationToken ct)
    {
        if (thread.Viewer is not Guid user) return false;
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        // Do not race a deletion or a publication that replaced this block after the session check.
        await EfCourseRepository.Lock(db, thread.CourseId, ct, shared: true);
        if (!await db.Courses.AnyAsync(c => c.Id == thread.CourseId && c.PublishedVersionId == thread.VersionId &&
            c.BlockReason == null, ct)) return false;
        db.CourseBlockComments.Add(new CourseBlockComment
        {
            CourseId = thread.CourseId, BlockId = thread.BlockId, UserId = user, Text = text
        });
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return true;
    }

    public async Task<bool> DeleteOwn(CourseDiscussion thread, long comment, CancellationToken ct) =>
        thread.Viewer is Guid user && await Messages(thread).Where(c => c.Id == comment && c.UserId == user)
            .ExecuteDeleteAsync(ct) == 1;
}
