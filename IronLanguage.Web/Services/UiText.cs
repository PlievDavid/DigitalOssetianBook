using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Unicode;

namespace IronLanguage.Web.Services;

// Russian UI literals are the keys and the fallback. Never pass lesson data or user input here.
public sealed class UiText(IHttpContextAccessor accessor)
{
    public const string Cookie = "Adam.UiLanguage";
    public bool IsOssetian { get; } = accessor.HttpContext?.Request.Cookies[Cookie] == "os";
    public string Language => IsOssetian ? "os" : "ru";
    public string this[string label] => IsOssetian ? Labels.GetValueOrDefault(label, label) : label;

    private static readonly Dictionary<string, string> Labels = Load();
    private static Dictionary<string, string> Load()
    {
        using var stream = typeof(UiText).Assembly.GetManifestResourceStream("IronLanguage.Web.Interface.os.json")
            ?? throw new InvalidOperationException("Не найден словарь интерфейса.");
        return JsonSerializer.Deserialize<Dictionary<string, string>>(stream)!;
    }

    // One static, cacheable bundle, shared by all pages; no request or user data.
    public static readonly string ClientScript =
        "(() => { const labels = " + JsonSerializer.Serialize(Labels, new JsonSerializerOptions
        {
            Encoder = JavaScriptEncoder.Create(UnicodeRanges.BasicLatin, UnicodeRanges.Cyrillic, UnicodeRanges.GeneralPunctuation)
        }) + ";" +
        "window.AdamText = key => Object.hasOwn(labels, key) ? labels[key] : key; })();";
}
