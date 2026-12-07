using System.Globalization;
using System.Text;
using WeCantSpell.Hunspell;

namespace IronLanguage.Web.Services;

public sealed record SpellcheckIssue(string Word, IReadOnlyList<string> Suggestions);

/// <summary>
/// Проверка осетинской орфографии по словарю Hunspell. Словарь загружается один раз
/// и используется только редактором материалов, поэтому проверка не влияет на учеников.
/// </summary>
public sealed class OssetianSpellChecker
{
    private const int MaxIssues = 50;
    private readonly Lazy<WordList?> _words;
    private readonly ILogger<OssetianSpellChecker> _logger;

    public OssetianSpellChecker(IWebHostEnvironment environment, ILogger<OssetianSpellChecker> logger)
    {
        _logger = logger;
        _words = new Lazy<WordList?>(() => Load(environment), LazyThreadSafetyMode.ExecutionAndPublication);
    }

    public IReadOnlyList<SpellcheckIssue> CheckTexts(IEnumerable<string?> texts)
    {
        var words = _words.Value;
        if (words is null) return [];

        var issues = new List<SpellcheckIssue>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var text in texts)
        {
            foreach (var token in Tokenize(text))
            {
                var word = OssetianText.FixAe(token).Normalize(NormalizationForm.FormC);
                if (word.Length == 0 || !seen.Add(word)) continue;
                if (IsKnown(words, word)) continue;

                issues.Add(new SpellcheckIssue(word, Suggest(words, word)));
                if (issues.Count >= MaxIssues) return issues;
            }
        }

        return issues;
    }

    private static bool IsKnown(WordList words, string word) =>
        words.Check(word) || words.Check(word.ToLowerInvariant());

    private static IReadOnlyList<string> Suggest(WordList words, string word)
    {
        var values = words.Suggest(word).ToList();
        var lower = word.ToLowerInvariant();
        if (!string.Equals(lower, word, StringComparison.Ordinal)) values.AddRange(words.Suggest(lower));
        return values
            .Select(OssetianText.FixAe)
            .Where(value => !string.IsNullOrWhiteSpace(value))
            .Distinct(StringComparer.Ordinal)
            .Take(3)
            .ToArray();
    }

    private WordList? Load(IWebHostEnvironment environment)
    {
        var dictionary = Path.Combine(environment.ContentRootPath, "Data", "spelling", "os.dic");
        var affix = Path.Combine(environment.ContentRootPath, "Data", "spelling", "os.aff");
        if (!File.Exists(dictionary) || !File.Exists(affix))
        {
            _logger.LogWarning("Словарь осетинской орфографии не найден: {Dictionary}", dictionary);
            return null;
        }

        try
        {
            var words = WordList.CreateFromFiles(dictionary);
            foreach (var warning in words.Affix.Warnings)
                _logger.LogWarning("Осетинский словарь: {Warning}", warning);
            return words;
        }
        catch (Exception error)
        {
            _logger.LogError(error, "Не удалось загрузить словарь осетинской орфографии: {Dictionary}", dictionary);
            return null;
        }
    }

    private static IEnumerable<string> Tokenize(string? text)
    {
        if (string.IsNullOrWhiteSpace(text)) yield break;
        var current = new StringBuilder();
        foreach (var character in text)
        {
            if (IsWordChar(character)) { current.Append(character); continue; }
            if (TakeToken(current) is { } token) yield return token;
        }
        if (TakeToken(current) is { } last) yield return last;
    }

    private static string? TakeToken(StringBuilder builder)
    {
        if (builder.Length == 0) return null;
        var value = builder.ToString();
        builder.Clear();

        var start = 0;
        var end = value.Length;
        while (start < end && !char.IsLetter(value[start])) start++;
        while (end > start && !char.IsLetter(value[end - 1])) end--;
        return start < end ? value[start..end] : null;
    }

    private static bool IsWordChar(char character) =>
        char.IsLetter(character)
        || char.GetUnicodeCategory(character) is UnicodeCategory.NonSpacingMark or UnicodeCategory.SpacingCombiningMark or UnicodeCategory.EnclosingMark
        || character is '\'' or '’' or '‘' or 'ʼ' or '-' or '‐';
}
