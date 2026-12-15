namespace IronLanguage.Web.Models;

public static class ExerciseDialectLabels
{
    public static readonly IReadOnlyDictionary<string, string> Names = new Dictionary<string, string>
    {
        ["Iron"] = "Иронский",
        ["Dval"] = "Дигорский",
        ["Kudar"] = "Кударский"
    };

    public static string? Name(string? code) => Names.GetValueOrDefault(code ?? "");
}
