using System.Text.Json;

namespace IronLanguage.Db;

internal static class ExerciseSearch
{
    public static string Normalize(string? text) => string.IsNullOrWhiteSpace(text) ? "" :
        string.Join(' ', text.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries))
            .ToLowerInvariant().Replace('æ', 'ӕ').Replace("\u0301", "");

    public static bool Matches(string term, params ReadOnlySpan<string?> fields)
    {
        if (term.Length == 0) return true;
        foreach (var field in fields)
            if (Normalize(field).Contains(term, StringComparison.Ordinal)) return true;
        return false;
    }
}

/// <summary>Only fields already shown in the question. Never index arbitrary text from a script.</summary>
public sealed record ExerciseHeading(string? Title, string? Detail = null, bool Comic = false)
{
    // In particular, no right column, answers, lines, captions, audio transcripts or hints.
    private sealed record Prompt(string? Left);
    private sealed record Person(string? Name);
    private sealed record Source(string? Title, string? RussianPrompt, string? Question, string? Ossetian,
        Prompt?[]? Pairs, string?[]? Groups, string? Prompt, string? Blank, string? Mode,
        Person?[]? Characters, Person? Player);

    private static string Compact(string value)
    {
        var text = string.Join(' ', value.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
        if (text.Length <= 80) return text;
        var length = char.IsHighSurrogate(text[78]) ? 78 : 79;
        return text[..length].TrimEnd() + "…";
    }

    private static string List(string prefix, IEnumerable<string?> values)
    {
        var names = values.Where(s => !string.IsNullOrWhiteSpace(s)).Take(4).ToArray();
        return names.Length == 0 ? prefix : Compact(prefix + ": " + string.Join(", ", names.Take(3)) + (names.Length > 3 ? "…" : ""));
    }

    public static string Matching(IEnumerable<string?> prompts) => List("Найдите пары", prompts);
    public static string Grouping(IEnumerable<string?> groups) => List("Группы", groups);
    public static string Dialogue(IEnumerable<string?> names, bool comic) => List(comic ? "Комикс" : "Диалог", names);
    public static string Picture(string? mode) => mode == "free" ? "Напишите слово по картинке" : "Выберите слово по картинке";

    public static string Grammar(string? prompt, string? blank)
    {
        // Do not echo an unmasked sentence from an incomplete or malformed script.
        var marker = blank?.Trim();
        if (!string.IsNullOrEmpty(marker) && prompt?.Split(marker) is [var left, var right])
        {
            var masked = Compact(left + "…" + right);
            if (masked.Length > 1) return masked;
        }
        return "Вставьте пропущенную форму";
    }

    public static ExerciseHeading Read(string kind, string? payload)
    {
        if (string.IsNullOrWhiteSpace(payload)) return new(Title: null);
        try
        {
            if (JsonSerializer.Deserialize<Source>(payload, JsonSerializerOptions.Web) is not { } data)
                return new(Title: null);
            return kind switch
            {
                "word" => new(data.Ossetian),
                "choice" or "listening" => new(data.Question),
                "translation" or "audio" or "video" => new(data.RussianPrompt),
                "matching" when data.Pairs is { Length: > 0 } => new(data.Title, Matching(data.Pairs.Select(p => p?.Left))),
                "grouping" when data.Groups is { Length: > 0 } => new(data.Title, Grouping(data.Groups)),
                "grammar" => new(data.Title, Grammar(data.Prompt, data.Blank)),
                "picture" => new(data.Title, Picture(data.Mode)),
                "dialogue" => new(data.Title, Dialogue((data.Characters ?? []).Select(p => p?.Name).Append(data.Player?.Name), data.Player is not null), data.Player is not null),
                _ => new(data.Title)
            };
        }
        catch (JsonException) { return new(Title: null); }
    }
}
