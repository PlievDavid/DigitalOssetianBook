using IronLanguage.Db;

namespace IronLanguage.Web.Models;

public sealed record ExerciseCatalogModel(string Query, string? Dialect, int Page,
    IReadOnlyDictionary<string, int>? Counts = null, CatalogResults? Results = null)
{
    public bool Searching => Query.Length != 0 || !string.IsNullOrEmpty(Dialect);
}
