using System.Data;
using Microsoft.EntityFrameworkCore;

namespace IronLanguage.Db;

public sealed class CourseRating
{
    public const int TextLimit = 1000;
    public Guid CourseId { get; set; }
    public Guid UserId { get; set; }
    public int Score { get; set; }
    public Guid ReviewId { get; set; }
    public string? Text { get; set; }
    public DateTimeOffset? UpdatedAt { get; set; }
    public bool Hidden { get; set; }
    public bool Withdrawn { get; set; }
}

public sealed record CourseReviewAccess(bool Active, bool Owner, bool CompletedLesson, bool Admin)
{
    public bool CanWrite => Active && !Owner && CompletedLesson;
}

public sealed record CourseReviewItem(Guid ReviewId, string? Name, int Score, string? Text, DateTimeOffset? UpdatedAt, bool Hidden);
public sealed record CourseReviewFeed(CourseReviewAccess Access, int Count, double? Average, int TextCount, int HiddenCount,
    CourseReviewItem? Mine, CourseReviewItem[] Items, int Page, int Pages);
public enum ReviewResult { Success, Missing, Forbidden }

public interface ICourseRatingRepository
{
    Task<CourseReviewFeed?> Read(Guid course, Guid? actor, int page, bool hidden, CancellationToken ct);
    Task<ReviewResult> Save(Guid course, Guid actor, int score, string? text, CancellationToken ct);
    Task<ReviewResult> Delete(Guid course, Guid actor, CancellationToken ct);
    Task<ReviewResult> Moderate(Guid course, Guid actor, Guid reviewId, bool hidden, string reason, CancellationToken ct);
}

public sealed class EfCourseRatingRepository(AdamDbContext db) : ICourseRatingRepository
{
    private const int PageSize = 5;

    // Real learner sessions have a user and a published version FK. Previews and guests live only in GuestLearningStore.
    private Task<CourseReviewAccess?> Access(Guid course, Guid? actor, CancellationToken ct) =>
        db.Courses.Where(c => c.Id == course && c.PublishedVersionId != null && !c.Archived && c.BlockReason == null)
            .Select(c => new CourseReviewAccess(
                db.Users.Any(u => u.Id == actor && !u.IsBlocked),
                c.OwnerId == actor,
                db.CourseLessonSessions.Any(s => s.CourseId == c.Id && s.UserId == actor && s.CompletedAt != null),
                (from membership in db.UserRoles join role in db.Roles on membership.RoleId equals role.Id
                 where membership.UserId == actor && role.Name == "Admin" select role.Id).Any()))
            .SingleOrDefaultAsync(ct);

    public async Task<CourseReviewFeed?> Read(Guid course, Guid? actor, int page, bool hidden, CancellationToken ct)
    {
        // Keep the summary, the viewer's card and the page consistent across concurrent edits.
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var access = await Access(course, actor, ct);
        if (access is null || (actor.HasValue && !access.Active) || (hidden && !access.Admin)) return null;
        var ratings = from rating in db.CourseRatings.AsNoTracking()
                      join user in db.Users on rating.UserId equals user.Id
                      where rating.CourseId == course && !rating.Withdrawn && !user.IsBlocked
                      select new { rating, user.PublicName };
        var summary = await ratings.Where(x => !x.rating.Hidden).GroupBy(x => x.rating.CourseId)
            .Select(g => new { Count = g.Count(), Average = g.Average(x => x.rating.Score), TextCount = g.Count(x => x.rating.Text != null) })
            .SingleOrDefaultAsync(ct);
        var mine = actor.HasValue ? await ratings.Where(x => x.rating.UserId == actor)
            .Select(x => new CourseReviewItem(x.rating.ReviewId, x.PublicName, x.rating.Score,
                x.rating.Text, x.rating.UpdatedAt, x.rating.Hidden)).SingleOrDefaultAsync(ct) : null;
        // The current user's review is always pinned, not repeated in the shared list.
        var other = ratings.Where(x => x.rating.UserId != actor);
        var hiddenCount = access.Admin ? await other.CountAsync(x => x.rating.Hidden, ct) : 0;
        var count = hidden ? hiddenCount : (summary?.TextCount ?? 0) - (mine is { Hidden: false, Text: not null } ? 1 : 0);
        var pages = Math.Max(1, (int)Math.Ceiling(count / (double)PageSize));
        page = Math.Clamp(page, 1, pages);
        var rows = await other.Where(x => x.rating.Hidden == hidden && (hidden || x.rating.Text != null))
            .OrderByDescending(x => x.rating.UpdatedAt).ThenBy(x => x.rating.ReviewId)
            .Skip((page - 1) * PageSize).Take(PageSize)
            .Select(x => new CourseReviewItem(x.rating.ReviewId, x.PublicName, x.rating.Score,
                x.rating.Text, x.rating.UpdatedAt, x.rating.Hidden)).ToArrayAsync(ct);
        await tx.CommitAsync(ct);
        return new(access, summary?.Count ?? 0, summary?.Average, summary?.TextCount ?? 0, hiddenCount, mine, rows, page, pages);
    }

    private async Task<ReviewResult> Change(Guid course, Guid actor, Func<CourseReviewAccess, Task<ReviewResult>> change, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        // Same lock as course removal/publication. No orphan rating and no duplicate on simultaneous first saves.
        await EfCourseRepository.Lock(db, course, ct);
        var access = await Access(course, actor, ct);
        if (access is null) return ReviewResult.Missing;
        if (!access.Active) return ReviewResult.Forbidden;
        var result = await change(access);
        if (result != ReviewResult.Success) return result;
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return result;
    }

    public Task<ReviewResult> Save(Guid course, Guid actor, int score, string? text, CancellationToken ct) =>
        Change(course, actor, async access =>
        {
            if (!access.CanWrite) return ReviewResult.Forbidden;
            var rating = await db.CourseRatings.SingleOrDefaultAsync(r => r.CourseId == course && r.UserId == actor, ct);
            if (rating is null)
            {
                rating = new CourseRating { CourseId = course, UserId = actor };
                db.CourseRatings.Add(rating);
            }
            else if (!rating.Withdrawn && rating.Score == score && rating.Text == text) return ReviewResult.Success;
            // Editing a hidden review never makes it public again.
            rating.Withdrawn = false;
            rating.Score = score;
            rating.Text = text;
            rating.UpdatedAt = DateTimeOffset.UtcNow;
            return ReviewResult.Success;
        }, ct);

    public Task<ReviewResult> Delete(Guid course, Guid actor, CancellationToken ct) =>
        Change(course, actor, async _ =>
        {
            var rating = await db.CourseRatings.SingleOrDefaultAsync(r => r.CourseId == course && r.UserId == actor, ct);
            if (rating is { Hidden: true })
            {
                // Erase the submission but keep the moderation gate across delete → new review.
                // Score is NOT NULL with a 1..5 constraint; the placeholder is never read as a rating.
                rating.Withdrawn = true;
                rating.Text = null;
                rating.UpdatedAt = null;
                rating.Score = 1;
            }
            else if (rating is not null) db.CourseRatings.Remove(rating);
            return ReviewResult.Success;
        }, ct);

    public Task<ReviewResult> Moderate(Guid course, Guid actor, Guid reviewId, bool hidden, string reason, CancellationToken ct) =>
        Change(course, actor, async access =>
        {
            if (!access.Admin) return ReviewResult.Forbidden;
            var row = await db.CourseRatings.SingleOrDefaultAsync(r => r.CourseId == course && r.ReviewId == reviewId, ct);
            if (row is null || row.Withdrawn || row.UserId == actor) return ReviewResult.Missing;
            if (row.Hidden == hidden) return ReviewResult.Success;
            row.Hidden = hidden;
            db.AdminAudits.Add(new AdminAudit
            {
                ActorId = actor, TargetId = reviewId, Action = "course-review-visibility", Reason = reason,
                Before = hidden ? "visible" : "hidden", After = hidden ? "hidden" : "visible"
            });
            return ReviewResult.Success;
        }, ct);
}
