using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using IronLanguage.Db;
using IronLanguage.Web.Models;

namespace IronLanguage.Web.Services;

public sealed record AchievementRequirement(string Metric, int Target);
public sealed record AchievementRule(string Id, string Title, string Hint, string Category,
    AchievementRequirement[] Requirements, bool Secret)
{
    public bool Earned(IReadOnlyDictionary<string, int> values) =>
        Requirements.All(r => values.GetValueOrDefault(r.Metric) >= r.Target);

    public AchievementCard Card(IReadOnlyDictionary<string, int> values, Achievement? granted, int index)
    {
        bool unlocked = granted is not null || Earned(values);
        if (Secret && !unlocked)
            return new($"mystery-{index}", "Секретное достижение", "Откроется по ходу занятий",
                Category, true, false, 0, 1, null, []);

        var steps = Requirements.Select(r => new AchievementStep(r.Metric,
            unlocked ? r.Target : Math.Clamp(values.GetValueOrDefault(r.Metric), 0, r.Target), r.Target)).ToArray();
        // A silent historical import has a registration time, not an actual date of discovery.
        return new(Id, Title, Hint, Category, Secret, unlocked,
            steps.Length == 1 ? steps[0].Current : steps.Count(s => s.Current == s.Target),
            steps.Length == 1 ? steps[0].Target : steps.Length,
            granted?.NoticeId is null ? null : granted.AwardedAt, steps.Length == 1 ? [] : steps);
    }
}

public static class AchievementCatalog
{
    public static IReadOnlyList<AchievementRule> Rules { get; } = Load();
    public static IReadOnlyDictionary<string, AchievementRule> ByCode { get; } = Rules.ToDictionary(r => r.Id);

    private static IReadOnlyList<AchievementRule> Load()
    {
        using var stream = typeof(AchievementCatalog).Assembly.GetManifestResourceStream(
            "IronLanguage.Web.Resources.Achievements.catalog.json")
            ?? throw new InvalidOperationException("Каталог достижений не включён в сборку.");
        var rules = JsonSerializer.Deserialize<AchievementRule[]>(stream, new JsonSerializerOptions(JsonSerializerDefaults.Web)
            { UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow, RespectRequiredConstructorParameters = true })!;
        if (rules.Length != 100 || rules.Select(r => r.Id).Distinct().Count() != rules.Length ||
            rules.Select(r => r.Title).Distinct().Count() != rules.Length ||
            rules.Any(r => !Regex.IsMatch(r.Id, "^[a-z][a-z0-9-]{0,62}$") || r.Id.StartsWith("mystery-", StringComparison.Ordinal) ||
                string.IsNullOrWhiteSpace(r.Title) || string.IsNullOrWhiteSpace(r.Hint) || string.IsNullOrWhiteSpace(r.Category) ||
                r.Requirements.Length == 0 || r.Requirements.Select(c => c.Metric).Distinct().Count() != r.Requirements.Length ||
                r.Requirements.Any(c => c.Target <= 0 || string.IsNullOrWhiteSpace(c.Metric))))
            throw new InvalidOperationException("Проверьте коды, названия и условия достижений.");
        return Array.AsReadOnly(rules);
    }
}

public sealed class AchievementService(IAchievementRepository repository, ICourseLearningRepository courses, TimeProvider time)
{
    public Task<int> Prepare(Guid user, AchievementSource source, CancellationToken ct) =>
        Synchronize(user, source, true, ct);

    public Task<int> Confirm(Guid user, AchievementSource source, CancellationToken ct) =>
        Synchronize(user, source, false, ct);

    private Task<int> Synchronize(Guid user, AchievementSource source, bool baseline, CancellationToken ct) =>
        repository.Synchronize(user, source, baseline, time.GetUtcNow(), async (json, affected) =>
        {
            var counters = JsonSerializer.Deserialize<Dictionary<string, int>>(json)!;
            foreach (var (key, value) in await Read(user, affected, ct)) counters[key] = value;
            var codes = AchievementCatalog.Rules.Where(r => r.Earned(counters)).Select(r => r.Id).ToArray();
            return new(JsonSerializer.Serialize(counters), codes);
        }, ct);

    // GET is read-only. Even before activation a returning learner sees all old
    // milestones, without retroactive unread notifications or invented dates.
    public async Task<AchievementPage> Page(Guid user, CancellationToken ct)
    {
        var counters = await Read(user, AchievementSource.All, ct);
        var granted = (await repository.Granted(user, ct)).ToDictionary(a => a.Code);
        return new(AchievementCatalog.Rules.Select((r, i) => r.Card(counters, granted.GetValueOrDefault(r.Id), i + 1)).ToArray());
    }

    private async Task<Dictionary<string, int>> Read(Guid user, AchievementSource source, CancellationToken ct)
    {
        var result = await repository.Counters(user, source, ct);
        if (source.HasFlag(AchievementSource.Courses))
        {
            var sessions = await repository.Lessons(user, ct);
            var completed = sessions.Where(s => s.CompletedAt != null).ToArray();
            result["completedLessons"] = completed.DistinctBy(s => (s.CourseId, s.LessonId)).Count();
            var ids = completed.Select(s => s.CourseId).ToHashSet();
            var history = sessions.Where(s => ids.Contains(s.CourseId)).ToLookup(s => s.CourseId);
            var snapshots = ids.Count == 0 ? [] : await courses.Snapshots(
                history.SelectMany(g => g.Select(s => s.VersionId)).Distinct().ToArray(), ct);
            // Use the player's rules, including carried-over credits and changed blocks.
            result["completedCourses"] = snapshots.GroupBy(v => v.CourseId).Count(group =>
                CourseLearningService.FirstCompletion(history[group.Key], group.ToDictionary(v => v.Id)) is not null);
        }
        if (source == AchievementSource.All &&
            AchievementCatalog.Rules.SelectMany(r => r.Requirements).Any(c => !result.ContainsKey(c.Metric)))
            throw new InvalidOperationException("В каталоге есть неизвестный показатель достижения.");
        return result;
    }
}
