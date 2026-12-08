using System.Globalization;
using System.Text;
using WeCantSpell.Hunspell;

namespace IronLanguage.Web.Services;

public sealed record SpellcheckIssue(string Word, IReadOnlyList<string> Suggestions);

public sealed record SpellcheckMark(int Start, int Length);

/// <summary>
/// Проверка осетинской орфографии по словарю Hunspell. Словарь загружается один раз
/// и используется только редактором материалов, поэтому проверка не влияет на учеников.
/// </summary>
public sealed class OssetianSpellChecker
{
    private const int MaxIssues = 50;
    private const int MaxMarks = 500;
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
                var word = OssetianText.FixAe(token.Value).Normalize(NormalizationForm.FormC);
                if (word.Length == 0 || !seen.Add(word)) continue;
                if (IsKnown(words, word)) continue;

                issues.Add(new SpellcheckIssue(word, Suggest(words, word)));
                if (issues.Count >= MaxIssues) return issues;
            }
        }

        return issues;
    }

    /// <summary>
    /// Возвращает позиции всех слов с ошибками в исходном тексте. Клиент использует их,
    /// чтобы подчеркнуть слова прямо в поле, не повторяя правила токенизации.
    /// </summary>
    public IReadOnlyList<SpellcheckMark> FindMarks(string? text)
    {
        var words = _words.Value;
        if (words is null) return [];

        var marks = new List<SpellcheckMark>();
        foreach (var token in Tokenize(text))
        {
            var word = OssetianText.FixAe(token.Value).Normalize(NormalizationForm.FormC);
            if (word.Length == 0 || IsKnown(words, word)) continue;

            marks.Add(new SpellcheckMark(token.Start, token.Value.Length));
            if (marks.Count >= MaxMarks) break;
        }

        return marks;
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

    private static IEnumerable<Token> Tokenize(string? text)
    {
        if (string.IsNullOrWhiteSpace(text)) yield break;
        var current = new StringBuilder();
        var tokenStart = 0;
        for (var index = 0; index < text.Length; index++)
        {
            var character = text[index];
            if (IsWordChar(character))
            {
                if (current.Length == 0) tokenStart = index;
                current.Append(character);
                continue;
            }
            if (TakeToken(current, tokenStart) is { } token) yield return token;
        }
        if (TakeToken(current, tokenStart) is { } last) yield return last;
    }

    private static Token? TakeToken(StringBuilder builder, int start)
    {
        if (builder.Length == 0) return null;
        var value = builder.ToString();
        builder.Clear();

        var offset = 0;
        var end = value.Length;
        while (offset < end && !char.IsLetter(value[offset])) offset++;
        while (end > offset && !char.IsLetter(value[end - 1])) end--;
        return offset < end ? new Token(value[offset..end], start + offset) : null;
    }

    private readonly record struct Token(string Value, int Start);

    private static bool IsWordChar(char character) =>
        char.IsLetter(character)
        || char.GetUnicodeCategory(character) is UnicodeCategory.NonSpacingMark or UnicodeCategory.SpacingCombiningMark or UnicodeCategory.EnclosingMark
        || character is '\'' or '’' or '‘' or 'ʼ' or '-' or '‐';
}
