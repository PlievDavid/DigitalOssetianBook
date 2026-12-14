using IronLanguage.Db;

namespace IronLanguage.Web.Services;

public sealed record NotificationItem(CourseReplyNotice Reply, Guid LessonId, string CourseTitle, string LessonTitle);
public sealed record NotificationPage(NotificationItem[] Items, bool UnreadOnly, long? Before, long? Next, int Unread);

public sealed class NotificationService(INotificationRepository notices, ICourseLearningRepository courses, TimeProvider time)
{
    private const int PageSize = 20;
    private const int BatchSize = 50;
    private const int BadgeLimit = 100;
    private readonly Dictionary<Guid, CourseDraft> snapshots = [];
    private readonly Dictionary<(Guid User, Guid Course), Guid[]> opened = [];

    public async Task<NotificationPage> Page(Guid user, bool unreadOnly, long? before, CancellationToken ct)
    {
        var items = await Visible(user, unreadOnly, before, null, PageSize + 1, ct);
        var next = items.Length > PageSize ? items[PageSize - 1].Reply.Id : (long?)null;
        var unread = unreadOnly && before is null && next is null ? items.Length : await Unread(user, ct);
        return new(items[..Math.Min(PageSize, items.Length)], unreadOnly, before, next, unread);
    }

    public async Task<int> Unread(Guid user, CancellationToken ct) =>
        (await Visible(user, true, null, null, BadgeLimit, ct)).Length;

    public async Task<NotificationItem?> Find(Guid user, long id, CancellationToken ct) =>
        (await Visible(user, false, null, id, 1, ct)).SingleOrDefault();

    public async Task<bool> Mark(Guid user, long id, CancellationToken ct)
    {
        if (await Find(user, id, ct) is not { } item) return false;
        if (item.Reply.Unread) await notices.MarkRead(user, [id], time.GetUtcNow(), ct);
        return true;
    }

    public async Task MarkAll(Guid user, long through, CancellationToken ct)
    {
        // The form's upper bound protects newer replies arriving after the page was rendered.
        long? before = through == long.MaxValue ? null : through + 1;
        var now = time.GetUtcNow();
        while (true)
        {
            var batch = await Visible(user, true, before, null, BatchSize, ct);
            if (batch.Length == 0) return;
            await notices.MarkRead(user, batch.Select(x => x.Reply.Id).ToArray(), now, ct);
            if (batch.Length < BatchSize) return;
            before = batch[^1].Reply.Id;
        }
    }

    private async Task<NotificationItem[]> Visible(Guid user, bool unreadOnly, long? before, long? id, int limit, CancellationToken ct)
    {
        var result = new List<NotificationItem>();
        while (result.Count < limit)
        {
            var rows = await notices.Replies(user, unreadOnly, before, id, BatchSize, ct);
            if (rows.Length == 0) break;
            var missing = rows.Select(x => x.VersionId).Distinct().Where(v => !snapshots.ContainsKey(v)).ToArray();
            if (missing.Length != 0)
                foreach (var version in await courses.Snapshots(missing, ct))
                    snapshots[version.Id] = CourseLearningService.Read(version);

            foreach (var reply in rows)
            {
                if (!snapshots.TryGetValue(reply.VersionId, out var draft)) continue;
                // The same block ID may now point to a different exercise. Never open that discussion instead.
                var lesson = draft.Modules.SelectMany(m => m.Lessons).FirstOrDefault(l =>
                    l.Blocks.Any(b => b.Id == reply.BlockId && b.MaterialId == reply.MaterialId));
                if (lesson is null) continue;
                if (draft.Sequential)
                {
                    var key = (user, reply.CourseId);
                    if (!opened.TryGetValue(key, out var lessons))
                        opened[key] = lessons = await notices.OpenedLessons(user, reply.CourseId, ct);
                    if (!lessons.Contains(lesson.Id)) continue;
                }
                result.Add(new(reply, lesson.Id, draft.Title, lesson.Title));
                if (result.Count == limit) break;
            }
            if (rows.Length < BatchSize || id.HasValue) break;
            before = rows[^1].Id;
        }
        return result.ToArray();
    }
}
