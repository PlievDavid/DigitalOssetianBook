namespace IronLanguage.Web.Models;

public sealed record AchievementPage(IReadOnlyList<AchievementCard> Items)
{
    public int UnlockedCount => Items.Count(item => item.IsUnlocked);
    public int TotalCount => Items.Count;
}

public sealed record AchievementCard(
    string Id, string Title, string Hint, string Category,
    bool IsSecret, bool IsUnlocked, int Current, int Target, DateTimeOffset? UnlockedAt,
    IReadOnlyList<AchievementStep> Steps);

public sealed record AchievementStep(string Metric, int Current, int Target);
