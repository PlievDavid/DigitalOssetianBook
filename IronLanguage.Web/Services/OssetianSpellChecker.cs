using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using IronLanguage.Spellcheck;
using WeCantSpell.Hunspell;

namespace IronLanguage.Web.Services;

public sealed record SpellcheckIssue(string Word, IReadOnlyList<string> Suggestions);

public sealed record SpellcheckMark(int Text, int Start, int Length);

public sealed record SpellcheckReport(IReadOnlyList<SpellcheckIssue> Issues, IReadOnlyList<SpellcheckMark> Marks);

/// <summary>
/// Проверка осетинской орфографии по словарю Hunspell. Словарь загружается один раз
/// и используется только редактором материалов, поэтому проверка не влияет на учеников.
/// </summary>
public sealed class OssetianSpellChecker
{
    private const int MaxIssues = 50;
    private const int MaxMarks = 500;
    private const int MaxSuggestionLength = 64;
    private readonly Lazy<WordList?> _words;
    private readonly Lazy<HashSet<string>> _projectWords;
    private readonly ILogger<OssetianSpellChecker> _logger;

    public OssetianSpellChecker(IWebHostEnvironment environment, ILogger<OssetianSpellChecker> logger, bool requireVerifiedDictionary = false)
    {
        _logger = logger;
        _words = new Lazy<WordList?>(() => Load(environment, requireVerifiedDictionary), LazyThreadSafetyMode.ExecutionAndPublication);
        _projectWords = new Lazy<HashSet<string>>(() => LoadProjectWords(requireVerifiedDictionary ? AppContext.BaseDirectory : environment.ContentRootPath), LazyThreadSafetyMode.ExecutionAndPublication);
    }

    public void EnsureDictionaryReady()
    {
        if (_words.Value is null)
            throw new InvalidOperationException(
                "Словарь проверки орфографии не загружен. Проверьте Data/spelling в опубликованном приложении и заново выполните dotnet publish.");
    }

    /// <summary>
    /// Проверяет несколько текстов за один проход. Возвращает уникальные слова
    /// и все позиции ошибок с номером исходного текста. Общие лимиты: 50 уникальных
    /// слов и 500 позиций на запрос.
    /// </summary>
    public SpellcheckReport Check(IReadOnlyList<string?> texts, CancellationToken cancellationToken = default)
    {
        var words = _words.Value;
        if (words is null) return new SpellcheckReport([], []);
        var projectWords = _projectWords.Value;

        var issues = new List<SpellcheckIssue>();
        var marks = new List<SpellcheckMark>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        for (var textIndex = 0; textIndex < texts.Count; textIndex++)
        {
            foreach (var token in Tokenize(texts[textIndex]))
            {
                cancellationToken.ThrowIfCancellationRequested();
                var word = Normalize(token.Value);
                if (word.Length == 0 || IsKnown(words, projectWords, word)) continue;

                if (seen.Add(word) && issues.Count < MaxIssues)
                    issues.Add(new SpellcheckIssue(word, Suggest(words, word)));

                if (marks.Count < MaxMarks)
                    marks.Add(new SpellcheckMark(textIndex, token.Start, token.Value.Length));
                if (marks.Count >= MaxMarks) return new SpellcheckReport(issues, marks);
            }
        }

        return new SpellcheckReport(issues, marks);
    }

    private static string Normalize(string value) =>
        OssetianText.FixAe(value).Normalize(NormalizationForm.FormC);

    private static bool IsKnown(WordList words, HashSet<string> projectWords, string word) =>
        projectWords.Contains(word)
        || projectWords.Contains(word.ToLowerInvariant())
        || words.Check(word)
        || words.Check(word.ToLowerInvariant());

    private HashSet<string> LoadProjectWords(string root)
    {
        var path = Path.Combine(root, "Data", "spelling", "project-words.txt");
        if (!File.Exists(path)) return new HashSet<string>(StringComparer.Ordinal);

        try
        {
            return File.ReadLines(path, Encoding.UTF8)
                .Select(line => line.Trim())
                .Where(line => line.Length > 0 && !line.StartsWith('#'))
                .Select(Normalize)
                .ToHashSet(StringComparer.Ordinal);
        }
        catch (Exception error)
        {
            _logger.LogError(error, "Не удалось загрузить проектный список осетинских слов: {Path}", path);
            return new HashSet<string>(StringComparer.Ordinal);
        }
    }

    private static IReadOnlyList<string> Suggest(WordList words, string word)
    {
        if (word.Length > MaxSuggestionLength) return [];

        var values = words.Suggest(word).ToList();
        var lower = word.ToLowerInvariant();
        if (!string.Equals(lower, word, StringComparison.Ordinal)) values.AddRange(words.Suggest(lower));
        return values
            .Select(Normalize)
            .Where(value => !string.IsNullOrWhiteSpace(value))
            .Distinct(StringComparer.Ordinal)
            .Take(3)
            .ToArray();
    }

    private WordList? Load(IWebHostEnvironment environment, bool requireVerifiedDictionary)
    {
        var root = requireVerifiedDictionary ? AppContext.BaseDirectory : environment.ContentRootPath;
        var dictionary = Path.Combine(root, "Data", "spelling", "os.dic");
        var affix = Path.Combine(root, "Data", "spelling", "os.aff");
        if (!File.Exists(dictionary) || !File.Exists(affix))
        {
            _logger.LogWarning("Словарь осетинской орфографии не найден: {Dictionary}", dictionary);
            return null;
        }

        try
        {
            if (requireVerifiedDictionary)
            {
                VerifyHash(dictionary, PinnedSpellcheckDictionary.DicSha256);
                VerifyHash(affix, PinnedSpellcheckDictionary.AffSha256);
            }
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

    private static void VerifyHash(string path, string expected)
    {
        using var file = File.OpenRead(path);
        var actual = Convert.ToHexString(SHA256.HashData(file));
        if (!string.Equals(actual, expected, StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException($"Неверный SHA-256 словаря: {path}; получен {actual}.");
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
