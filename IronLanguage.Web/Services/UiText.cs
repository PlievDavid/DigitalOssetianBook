using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Unicode;

namespace IronLanguage.Web.Services;

// Russian UI literals are the keys and the fallback. Never pass lesson data or user input here.
public sealed class UiText
{
    public const string Cookie = "Adam.UiLanguage";
    public const string VariantCookie = "Adam.UiOsVariant";
    public const string DefaultVariant = "iron";

    private sealed record Catalog(Dictionary<string, string> Labels, string ClientScript);
    private static readonly Dictionary<string, Catalog> Catalogs = new()
    {
        [DefaultVariant] = Load("os"),
        ["digor"] = Load("os.digor"),
        ["kudar"] = Load("os.kudar")
    };

    public UiText(IHttpContextAccessor accessor)
    {
        var cookies = accessor.HttpContext?.Request.Cookies;
        var variant = cookies?[VariantCookie];
        Variant = variant is not null && IsSupported(variant) ? variant : DefaultVariant;
        IsOssetian = cookies?[Cookie] == "os";
    }

    public bool IsOssetian { get; }
    public string Language => IsOssetian ? "os" : "ru";
    public string Variant { get; }

    // Most text in the partial catalogs is Russian. Mark exceptions at the label,
    // not by guessing a language from the rendered text (which may belong to a learner).
    public string ContentLanguage => IsOssetian && Variant == DefaultVariant ? "os" : "ru";
    public string LanguageFor(string key) => IsOssetian && Catalogs[Variant].Labels.ContainsKey(key) ? "os" : "ru";

    // The platform's os date names and count forms are Iron, not universal.
    public string FormatLocale => ContentLanguage == "os" ? "os" : "ru-RU";
    public string this[string label] => IsOssetian ? Catalogs[Variant].Labels.GetValueOrDefault(label, label) : label;
    public static bool IsSupported(string variant) => Catalogs.ContainsKey(variant);
    public static string? ScriptFor(string variant) => Catalogs.GetValueOrDefault(variant)?.ClientScript;

    private static Catalog Load(string resource)
    {
        using var stream = typeof(UiText).Assembly.GetManifestResourceStream($"IronLanguage.Web.Interface.{resource}.json")
            ?? throw new InvalidOperationException($"Не найден словарь интерфейса {resource}.");
        var labels = JsonSerializer.Deserialize<Dictionary<string, string>>(stream)
            ?? throw new InvalidOperationException($"Некорректный словарь интерфейса {resource}.");
        var json = JsonSerializer.Serialize(labels, new JsonSerializerOptions
        {
            Encoder = JavaScriptEncoder.Create(UnicodeRanges.BasicLatin, UnicodeRanges.Cyrillic, UnicodeRanges.GeneralPunctuation)
        });
        return new Catalog(labels, "(() => { const labels = " + json + ";" +
            "const has = key => Object.hasOwn(labels, key);" +
            "window.AdamText = key => has(key) ? labels[key] : key;" +
            "window.AdamText.lang = key => has(key) ? 'os' : 'ru'; })();");
    }
}
