using IronLanguage.Db;

namespace IronLanguage.Web.Services;

public sealed record NotificationItem(CourseReplyNotice Reply, Guid LessonId, string CourseTitle, string LessonTitle);
public sealed record InboxEntry(long Id, DateTimeOffset CreatedAt, bool Unread, string Name, string Detail, bool IsAward);
public sealed record NotificationPage(NotificationItem[] Items, bool UnreadOnly, long? Before, long? Next, int Unread,
    InboxEntry[] Entries, long? BeforeAward, long? NextAward, long Through, long ThroughAward);

public sealed class NotificationService(INotificationRepository notices, ICourseLearningRepository courses, TimeProvider time)
{
    private const int PageSize = 20;
    private const int BatchSize = 50;
    private const int BadgeLimit = 100;
    private readonly Dictionary<Guid, CourseDraft> snapshots = [];
    private readonly Dictionary<(Guid User, Guid Course), Guid[]> opened = [];

    public async Task<NotificationPage> Page(Guid user, bool unreadOnly, long? before, CancellationToken ct, long? beforeAward = null)
    {
        // Old ?before= links remain reply-only. New links carry one upper bound
        // per independent sequence. A date alone can drop events with equal times.
        var replies = await Visible(user, unreadOnly, before, null, PageSize + 1, ct);
        var awards = before != null && beforeAward == null ? [] :
            await notices.Awards(user, unreadOnly, beforeAward, null, PageSize + 1, ct);
        var entries = new List<InboxEntry>(PageSize);
        int r = 0, a = 0;
        while (entries.Count < PageSize && (r < replies.Length || a < awards.Length))
        {
            if (r >= replies.Length || a < awards.Length && awards[a].CreatedAt >= replies[r].Reply.CreatedAt)
            {
                var award = awards[a++];
                var rule = AchievementCatalog.ByCode.GetValueOrDefault(award.Code);
                entries.Add(new(award.Id, award.CreatedAt, award.Unread, rule?.Title ?? "Достижение",
                    rule?.Hint ?? "Смотрите в коллекции достижений.", true));
            }
            else
            {
                var reply = replies[r++];
                entries.Add(new(reply.Reply.Id, reply.Reply.CreatedAt, reply.Reply.Unread, reply.LessonTitle, reply.CourseTitle, false));
            }
        }
        var more = r < replies.Length || a < awards.Length;
        var through = replies.FirstOrDefault()?.Reply.Id ?? 0;
        var throughAward = awards.FirstOrDefault()?.Id ?? 0;
        long? next = !more ? null : r > 0 ? replies[r - 1].Reply.Id : through + 1;
        long? nextAward = !more || before != null && beforeAward == null ? null :
            a > 0 ? awards[a - 1].Id : throughAward + 1;
        var unread = unreadOnly && before is null && beforeAward is null && !more ? entries.Count : await Unread(user, ct);
        return new(replies[..r], unreadOnly, before, next, unread, entries.ToArray(), beforeAward, nextAward, through, throughAward);
    }

    public async Task<int> Unread(Guid user, CancellationToken ct)
    {
        int replies = (await Visible(user, true, null, null, BadgeLimit, ct)).Length;
        if (replies >= BadgeLimit) return BadgeLimit;
        return replies + (await notices.Awards(user, true, null, null, BadgeLimit - replies, ct)).Length;
    }

    public async Task<string?> MarkAward(Guid user, long id, CancellationToken ct)
    {
        var award = (await notices.Awards(user, false, null, id, 1, ct)).SingleOrDefault();
        if (award is null) return null;
        if (award.Unread) await notices.MarkAwards(user, id, false, time.GetUtcNow(), ct);
        return award.Code;
    }

    public async Task<NotificationItem?> Find(Guid user, long id, CancellationToken ct) =>
        (await Visible(user, false, null, id, 1, ct)).SingleOrDefault();

    public async Task<bool> Mark(Guid user, long id, CancellationToken ct)
    {
        if (await Find(user, id, ct) is not { } item) return false;
        if (item.Reply.Unread) await notices.MarkRead(user, [id], time.GetUtcNow(), ct);
        return true;
    }

    public async Task MarkAll(Guid user, long through, CancellationToken ct, long throughAward = 0)
    {
        // The form's upper bound protects newer replies arriving after the page was rendered.
        long? before = through == long.MaxValue ? null : through + 1;
        var now = time.GetUtcNow();
        if (throughAward > 0) await notices.MarkAwards(user, throughAward, true, now, ct);
        if (through <= 0) return;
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
