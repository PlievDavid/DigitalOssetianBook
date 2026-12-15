using IronLanguage.Db;

namespace IronLanguage.Web.Services;

public sealed record CourseReviewCard(Guid? ReviewId, string Name, int Score, string? Text, DateTimeOffset? UpdatedAt, bool Hidden);
public sealed record CourseReviews(int Count, double? Average, int TextCount, string Access, CourseReviewCard? Mine,
    CourseReviewCard[] Items, int Page, int Pages, bool CanModerate, int HiddenCount);

public sealed class CourseReviewService(ICourseRatingRepository repository)
{
    public async Task<CourseReviews?> Read(Guid course, Guid? actor, int page, bool hidden, CancellationToken ct)
    {
        var feed = await repository.Read(course, actor, page, hidden, ct);
        if (feed is null) return null;
        var access = !actor.HasValue ? "guest" : feed.Access.Owner ? "owner" : feed.Access.CanWrite ? "ready" : "study";
        CourseReviewCard Card(CourseReviewItem row)
        {
            // Public names are editable. Even a name accidentally set to an email must not leak it.
            var name = row.Name?.Trim();
            if (string.IsNullOrEmpty(name) || name.Contains('@')) name = "Ученик";
            return new(feed.Access.Admin ? row.ReviewId : null, name, row.Score, row.Text, row.UpdatedAt, row.Hidden);
        }
        return new(feed.Count, feed.Average is { } average ? Math.Round(average, 1, MidpointRounding.AwayFromZero) : null,
            feed.TextCount, access, feed.Mine is null ? null : Card(feed.Mine), feed.Items.Select(Card).ToArray(),
            feed.Page, feed.Pages, feed.Access.Admin, feed.HiddenCount);
    }

    public Task<ReviewResult> Save(Guid course, Guid actor, int score, string? text, CancellationToken ct)
    {
        if (score is < 1 or > 5) throw new ArgumentException("Выберите от одной до пяти звёзд.");
        var clean = Clean(text, CourseRating.TextLimit);
        return repository.Save(course, actor, score, clean.Length == 0 ? null : clean, ct);
    }

    public Task<ReviewResult> Delete(Guid course, Guid actor, CancellationToken ct) => repository.Delete(course, actor, ct);

    public Task<ReviewResult> Moderate(Guid course, Guid actor, Guid reviewId, bool hidden, string? reason, CancellationToken ct)
    {
        var clean = Clean(reason, 500);
        if (clean.Length < 3) throw new ArgumentException("Укажите причину изменения видимости.");
        return repository.Moderate(course, actor, reviewId, hidden, clean, ct);
    }

    private static string Clean(string? value, int limit)
    {
        var clean = (value ?? "").ReplaceLineEndings("\n").Trim();
        if (clean.Length > limit) throw new ArgumentException($"Сократите текст до {limit} символов.");
        if (clean.Any(c => char.IsControl(c) && c is not ('\n' or '\t')))
            throw new ArgumentException("Уберите управляющие символы из текста.");
        return clean;
    }
}
