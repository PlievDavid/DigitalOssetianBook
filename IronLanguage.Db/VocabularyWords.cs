using System.Text;

namespace IronLanguage.Db;

// Common key and translation rules for the personal vocabulary and word review.
public static class VocabularyWords
{
    public static string Normalize(string text) => string.Join(' ', text.Normalize(NormalizationForm.FormD)
        .Replace("\u0301", "").Replace("\u0341", "").Replace('æ', 'ӕ').Replace('Æ', 'Ӕ')
        .Normalize(NormalizationForm.FormC).ToLowerInvariant()
        .Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));

    public static string Combine(IEnumerable<string> values)
    {
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var result = new List<string>();
        foreach (var value in values)
        {
            var trimmed = value.Trim();
            if (trimmed.Length == 0) continue;
            var key = Normalize(trimmed);
            if (key.Length == 0 || !seen.Add(key)) continue;
            result.Add(trimmed);
        }
        return string.Join("; ", result);
    }
}
