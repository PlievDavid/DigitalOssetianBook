using IronLanguage.Web.Services;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Logging.Abstractions;

var checker = new OssetianSpellChecker(
    new TestEnvironment(AppContext.BaseDirectory),
    NullLogger<OssetianSpellChecker>.Instance);

Check("Известное слово", "фӕндыр", 0);
Check("Известное слово с заглавной буквы", "Фӕндыр", 0);
Check("Латинская æ нормализуется", "фæндыр", 0);
Check("Пунктуация и несколько слов", "фӕндыр, къӕбиц! рӕсугъд?", 0);
Check("Дефисное слово", "фӕндыр-къӕбиц", 0);
Check("Неизвестное слово", "фӕндырр", 1);
Check("Неизвестное слово среди известных", "фӕндыр ззз", 1);
Check("Повтор не дублируется", "фӕндырр фӕндырр", 1);

var manyUnknown = string.Join(' ', Enumerable.Range(0, 60)
    .Select(index => "ззз" + new string((char)('а' + index % 32), index / 32 + 1)));
var limited = checker.CheckTexts([manyUnknown]);
Require(limited.Count == 50, $"Ограничение количества слов: ожидалось 50, получено {limited.Count}.");

var issue = checker.CheckTexts(["фӕндырр"]).Single();
Require(issue.Suggestions.Count > 0, "Для неизвестного слова не предложены варианты.");

var markedText = "фӕндырр, фӕндыр, ззз";
var marks = checker.FindMarks(markedText);
Require(marks.Count == 2, $"Позиции ошибок: ожидалось 2, получено {marks.Count}.");
Require(markedText.Substring(marks[0].Start, marks[0].Length) == "фӕндырр", "Первая позиция указывает на неверное слово.");
Require(markedText.Substring(marks[1].Start, marks[1].Length) == "ззз", "Вторая позиция указывает на неверное слово.");

var latinMarks = checker.FindMarks("фæндырр фæндыр");
Require(latinMarks.Count == 1, "Позиции с латинской æ: ожидалась одна ошибка.");
Require(latinMarks[0] is { Start: 0, Length: 7 }, "Позиция с латинской æ не совпадает с исходным текстом.");

Console.WriteLine("Spellcheck checks passed.");

void Check(string name, string text, int expected)
{
    var issues = checker.CheckTexts([text]);
    Require(issues.Count == expected, $"{name}: ожидалось {expected}, получено {issues.Count}: {string.Join(", ", issues.Select(issue => issue.Word))}.");
}

static void Require(bool condition, string message)
{
    if (!condition) throw new Exception(message);
}

sealed class TestEnvironment(string root) : IWebHostEnvironment
{
    public string ApplicationName { get; set; } = "SpellcheckChecks";
    public IFileProvider WebRootFileProvider { get; set; } = new NullFileProvider();
    public string WebRootPath { get; set; } = Path.Combine(root, "wwwroot");
    public string EnvironmentName { get; set; } = "Development";
    public string ContentRootPath { get; set; } = root;
    public IFileProvider ContentRootFileProvider { get; set; } = new PhysicalFileProvider(root);
}
