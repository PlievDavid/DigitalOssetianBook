using Microsoft.EntityFrameworkCore;

namespace IronLanguage.Db;

public sealed class Course
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid OwnerId { get; set; }
    public bool Archived { get; set; }
    public string? BlockReason { get; set; }
    public Guid? PublishedVersionId { get; set; }
    public long DraftStamp { get; set; }
    public string DraftJson { get; set; } = "{}";
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class CourseVersion
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid CourseId { get; set; }
    public int Number { get; set; }
    public long SourceDraftStamp { get; set; }
    public string SnapshotJson { get; set; } = "{}";
    public DateTimeOffset PublishedAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed record CourseAccessState(bool Archived, string? BlockReason);

public sealed class CourseEnrollment
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid UserId { get; set; }
    public Guid CourseId { get; set; }
    public Guid VersionId { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}

public interface ICourseRepository
{
    Task<Course> Create(Guid owner, string draft, CancellationToken ct);
    Task<Course?> Owned(Guid id, Guid owner, CancellationToken ct);
    Task<CourseAccessState?> OwnedAccess(Guid id, Guid owner, CancellationToken ct);
    Task<Guid?> Owner(Guid id, CancellationToken ct);
    Task<Guid[]> OwnedIds(Guid owner, Guid[] ids, CancellationToken ct);
    Task<Course?> Save(Guid id, Guid owner, long stamp, string draft, CancellationToken ct);
    Task<bool> SavePhraseBatch(Guid id, Guid owner, long stamp, string draft,
        IReadOnlyList<(Guid Id, ExerciseMaterial Phrase)> materials, CancellationToken ct);
    Task<bool?> Delete(Guid id, Guid owner, long stamp, CancellationToken ct);
    Task<CourseVersion?> Publish(Guid id, Guid owner, long stamp, string snapshot, CancellationToken ct);
    Task<CourseEnrollment?> Enroll(Guid id, Guid user, CancellationToken ct);
    Task<CourseVersion?> ForLearner(Guid id, Guid user, CancellationToken ct);
    Task<CourseVersion[]> History(Guid id, Guid owner, CancellationToken ct);
    IAsyncEnumerable<string> MediaReferenceDocuments();
}

public sealed class EfCourseRepository(AdamDbContext db) : ICourseRepository
{
    public IAsyncEnumerable<string> MediaReferenceDocuments() =>
        db.Courses.Select(x => x.DraftJson)
            .Concat(db.CourseVersions.Select(x => x.SnapshotJson))
            .Concat(db.LibraryLessons.Select(x => x.LessonJson))
            .Concat(db.ContentRevisions.Where(x => x.Kind != "word" && x.Kind != "book" && x.Kind != "picture").Select(x => x.PayloadJson))
            .Concat(db.Exercises.Where(x => x.IllustrationsJson != "[]").Select(x => x.IllustrationsJson))
            .Concat(db.Attempts.Where(x => x.IllustrationsJson != "[]").Select(x => x.IllustrationsJson))
            .Concat(db.Dialogues.Select(x => x.ScriptJson))
            .Concat(db.Matchings.Select(x => x.ScriptJson))
            .Concat(db.Groupings.Select(x => x.ScriptJson))
            .Concat(db.Grammars.Select(x => x.ScriptJson))
            .Concat(db.DialogueSessions.Select(x => x.ScriptJson))
            .Concat(db.LessonRuns.Select(x => x.SnapshotJson))
            .Concat(db.CoursePracticeRuns.Select(x => x.StateJson))
            .Concat(db.Exercises.Where(x => x.Kind == "video" && x.AudioPath != null).Select(x => x.AudioPath!))
            .Concat(db.Attempts.Where(x => x.AudioPath != null && (x.AudioPath.EndsWith(".mp4") || x.AudioPath.EndsWith(".webm")))
                .Select(x => x.AudioPath!))
            .AsAsyncEnumerable();

    internal static Task Lock(AdamDbContext db, Guid id, CancellationToken ct, bool shared = false)
    {
        var key = "course-v2:" + id;
        return shared
            ? db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock_shared(hashtextextended({key}, 0))", ct)
            : db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key}, 0))", ct);
    }

    public async Task<Course> Create(Guid owner, string draft, CancellationToken ct)
    {
        var course = new Course { OwnerId = owner, DraftJson = draft };
        db.Courses.Add(course);
        await db.SaveChangesAsync(ct);
        return course;
    }

    public Task<Course?> Owned(Guid id, Guid owner, CancellationToken ct) =>
        db.Courses.AsNoTracking().SingleOrDefaultAsync(x => x.Id == id && x.OwnerId == owner, ct);

    public Task<CourseAccessState?> OwnedAccess(Guid id, Guid owner, CancellationToken ct) =>
        db.Courses.Where(x => x.Id == id && x.OwnerId == owner)
            .Select(x => new CourseAccessState(x.Archived, x.BlockReason)).SingleOrDefaultAsync(ct);

    public Task<Guid?> Owner(Guid id, CancellationToken ct) =>
        db.Courses.Where(x => x.Id == id).Select(x => (Guid?)x.OwnerId).SingleOrDefaultAsync(ct);

    public Task<Guid[]> OwnedIds(Guid owner, Guid[] ids, CancellationToken ct) =>
        db.Courses.Where(x => x.OwnerId == owner && ids.Contains(x.Id)).Select(x => x.Id).ToArrayAsync(ct);

    public Task<CourseVersion[]> History(Guid id, Guid owner, CancellationToken ct) =>
        db.CourseVersions.AsNoTracking().Where(v => v.CourseId == id && db.Courses.Any(c => c.Id == id && c.OwnerId == owner))
            .OrderByDescending(v => v.Number).ToArrayAsync(ct);

    private static Task<int> UpdateDraft(IQueryable<Course> current, string draft, CancellationToken ct) =>
        current.ExecuteUpdateAsync(s => s.SetProperty(x => x.DraftJson, draft)
            .SetProperty(x => x.DraftStamp, x => x.DraftStamp + 1), ct);

    public async Task<Course?> Save(Guid id, Guid owner, long stamp, string draft, CancellationToken ct)
    {
        var current = db.Courses.Where(x => x.Id == id && x.OwnerId == owner && x.DraftStamp == stamp);
        return await UpdateDraft(current, draft, ct) == 1 ? await Owned(id, owner, ct) : null;
    }

    public async Task<bool> SavePhraseBatch(Guid id, Guid owner, long stamp, string draft,
        IReadOnlyList<(Guid Id, ExerciseMaterial Phrase)> materials, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        // Сначала проверяем версию и блокируем строку курса. Повторный запрос не создаст лишних материалов.
        var current = db.Courses.Where(x => x.Id == id && x.OwnerId == owner && x.DraftStamp == stamp
            && !x.Archived && x.BlockReason == null);
        if (await UpdateDraft(current, draft, ct) != 1) return false;
        foreach (var material in materials)
            EfEditorRepository.AddCoursePhrase(db, owner, material.Id, material.Phrase);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return true;
    }

    public async Task<CourseVersion?> Publish(Guid id, Guid owner, long stamp, string snapshot, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await Lock(db, id, ct);
        var course = await Owned(id, owner, ct);
        if (course is null || course.DraftStamp != stamp || course.Archived || course.BlockReason != null) return null;
        var existing = await db.CourseVersions.AsNoTracking().SingleOrDefaultAsync(
            x => x.CourseId == id && x.SourceDraftStamp == stamp, ct);
        if (existing is not null) return existing;
        var number = (await db.CourseVersions.Where(x => x.CourseId == id).MaxAsync(x => (int?)x.Number, ct) ?? 0) + 1;
        var version = new CourseVersion { CourseId = id, Number = number, SourceDraftStamp = stamp, SnapshotJson = snapshot };
        db.CourseVersions.Add(version);
        await db.SaveChangesAsync(ct);
        // A concurrent save must not publish data validated against an older draft.
        var changed = await db.Courses.Where(x => x.Id == id && x.OwnerId == owner && x.DraftStamp == stamp && !x.Archived && x.BlockReason == null)
            .ExecuteUpdateAsync(s => s.SetProperty(x => x.PublishedVersionId, version.Id), ct);
        if (changed != 1) return null;
        await tx.CommitAsync(ct);
        return version;
    }

    public async Task<CourseEnrollment?> Enroll(Guid id, Guid user, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await Lock(db, id, ct);
        var course = await db.Courses.AsNoTracking().SingleOrDefaultAsync(x => x.Id == id && x.BlockReason == null, ct);
        if (course is null) return null;
        var existing = await db.CourseEnrollments.AsNoTracking().SingleOrDefaultAsync(x => x.CourseId == id && x.UserId == user, ct);
        if (existing is not null) return existing;
        if (course.Archived || course.PublishedVersionId is not Guid versionId) return null;
        var enrollment = new CourseEnrollment { CourseId = id, UserId = user, VersionId = versionId };
        db.CourseEnrollments.Add(enrollment);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return enrollment;
    }

    public async Task<bool?> Delete(Guid id, Guid owner, long stamp, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await Lock(db, id, ct);
        var owned = db.Courses.Where(c => c.Id == id && c.OwnerId == owner);
        // Clear the publication pointer and lock the row against a concurrent draft save.
        if (await owned.Where(c => c.DraftStamp == stamp)
            .ExecuteUpdateAsync(s => s.SetProperty(c => c.PublishedVersionId, (Guid?)null), ct) == 0)
            return await owned.AnyAsync(ct) ? false : null;

        var sessions = db.CourseLessonSessions.Where(s => s.CourseId == id);
        await db.Attempts.Where(a => sessions.Any(s => s.Id == a.LessonRunId)).ExecuteDeleteAsync(ct);
        await db.CourseBlockActivities.Where(a => a.CourseId == id).ExecuteDeleteAsync(ct);
        await db.CourseRatings.Where(r => r.CourseId == id).ExecuteDeleteAsync(ct);
        await sessions.ExecuteDeleteAsync(ct);
        await db.CourseEnrollments.Where(e => e.CourseId == id).ExecuteDeleteAsync(ct);
        await db.CourseVersions.Where(v => v.CourseId == id).ExecuteDeleteAsync(ct);
        await owned.ExecuteDeleteAsync(ct);
        await tx.CommitAsync(ct);
        return true;
    }

    public async Task<CourseVersion?> ForLearner(Guid id, Guid user, CancellationToken ct)
    {
        var enrollment = await db.CourseEnrollments.AsNoTracking().SingleOrDefaultAsync(x => x.CourseId == id && x.UserId == user, ct);
        return enrollment is null ? null : await db.CourseVersions.AsNoTracking().SingleOrDefaultAsync(
            x => x.Id == enrollment.VersionId && x.CourseId == id, ct);
    }
}
