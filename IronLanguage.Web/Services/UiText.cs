using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Unicode;

namespace IronLanguage.Web.Services;

// Russian UI literals are the keys and the fallback. Never pass lesson data or user input here.
public sealed class UiText
{
    public const string Cookie = "Adam.UiLanguage";
    public const string VariantCookie = "Adam.UiOsVariant";
    public const string TooltipCookie = "Adam.UiTooltips";
    public const string DefaultVariant = "iron";

    private sealed record Catalog(Dictionary<string, string> Labels, string ClientScript)
    {
        public string Version { get; } = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(ClientScript)))[..16];
    }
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
        var mode = cookies?[TooltipCookie];
        ShowTooltips = mode is "on" or "inline";
        InlineTranslation = mode == "inline";
    }

    public bool IsOssetian { get; }
    public bool ShowTooltips { get; }
    public bool InlineTranslation { get; }
    public string? HintLanguage => ShowTooltips ? (IsOssetian ? "ru" : "os") : null;
    public bool HasHint(string key) => ShowTooltips && Catalogs[Variant].Labels.TryGetValue(key, out var translation)
        && !string.IsNullOrWhiteSpace(translation) && translation != key;
    public string Variant { get; }
    public string ScriptVersion => Catalogs[Variant].Version;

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
        // The script is public and shared between both directions. Only the page
        // knows whether this dictionary is for the interface or for optional hints.
        return new Catalog(labels, $$"""
            (() => {
              const labels = {{json}};
              const hints = document.documentElement.dataset.uiHints;
              const translated = key => hints !== 'os' && Object.hasOwn(labels, key);
              const ui = key => translated(key) ? labels[key] : key;
              ui.lang = key => translated(key) ? 'os' : 'ru';
              if (hints) ui.hint = key => Object.hasOwn(labels, key) && labels[key] && labels[key] !== key
                ? (hints === 'os' ? labels[key] : key) : null;
              window.AdamText = ui;
            })();
            """);
    }
}
