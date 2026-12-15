using System.Text.Json;

namespace IronLanguage.Db;

public static class ExerciseDialects
{
    // Dval is the existing API and seed code for «Дигорский» in dialogues.
    public static bool Valid(string? code) => code is null or "" or "Iron" or "Dval" or "Kudar";

    public static string? ForStorage(string kind, string? code)
    {
        if (!Valid(code)) throw new ArgumentException("Выберите вариант осетинского.", nameof(code));
        return kind is "book" or "dialogue" || string.IsNullOrEmpty(code) ? null : code;
    }

    private sealed record DialogueMetadata(string? Dialect);

    public static string? ForRevision(ContentRevision revision)
    {
        if (revision.Kind != "dialogue") return revision.Dialect;
        // An unreadable legacy dialogue must not prevent the rest of the library from loading.
        try { return JsonSerializer.Deserialize<DialogueMetadata>(revision.PayloadJson, JsonSerializerOptions.Web)?.Dialect; }
        catch (JsonException) { return null; }
    }
}
