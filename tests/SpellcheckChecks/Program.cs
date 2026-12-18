using IronLanguage.Spellcheck;
using System.Security.Cryptography;
using System.Text.Json;
using IronLanguage.Web.Services;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Logging.Abstractions;

if (args is ["--published", var published])
{
    var directory = Path.GetFullPath(published);
    var spelling = Path.Combine(directory, "Data", "spelling");
    foreach (var entry in new[]
    {
        (Name: "os.aff", Expected: PinnedSpellcheckDictionary.AffSha256),
        (Name: "os.dic", Expected: PinnedSpellcheckDictionary.DicSha256),
    })
    {
        using var file = File.OpenRead(Path.Combine(spelling, entry.Name));
        var hash = Convert.ToHexString(SHA256.HashData(file));
        Require(string.Equals(hash, entry.Expected, StringComparison.OrdinalIgnoreCase),
            $"Неверный SHA-256 опубликованного файла {entry.Name}: {hash}.");
    }
    Require(File.Exists(Path.Combine(spelling, "MPL-2.0.txt")), "Лицензия не попала в publish.");
    Require(File.Exists(Path.Combine(spelling, "README.md")), "Атрибуция не попала в publish.");
    Require(File.Exists(Path.Combine(spelling, "project-words.txt")), "Список проекта не попал в publish.");

    var publishedChecker = new OssetianSpellChecker(
        new TestEnvironment(directory), NullLogger<OssetianSpellChecker>.Instance);
    publishedChecker.EnsureDictionaryReady();
    foreach (var correct in new[]
    {
        "фӕндыр", "Фӕндыр", "фæндыр", "ФÆНДЫР", "къӕбиц", "рӕсугъд",
        "ӕвзаг", "хӕдзар", "лӕппу", "чызг", "дон", "сывӕллон", "адӕм",
    })
        Require(publishedChecker.Check([correct]).Marks.Count == 0, $"Ложная отметка: {correct}.");
    foreach (var (typo, correction) in new[]
    {
        ("фӕндырр", "фӕндыр"), ("фæндырр", "фӕндыр"), ("хӕдзарр", "хӕдзар"),
        ("ӕвзааг", "ӕвзаг"), ("лӕпппу", "лӕппу"), ("адӕмм", "адӕм"),
    })
    {
        var report = publishedChecker.Check([typo]);
        Require(report.Marks.Count == 1 && report.Marks[0] is { Start: 0 } mark && mark.Length == typo.Length,
            $"Неверная позиция для {typo}.");
        Require(report.Issues.Single().Suggestions.FirstOrDefault() == correction,
            $"Неожиданная первая подсказка для {typo}.");
    }

    using var drafts = JsonDocument.Parse(File.ReadAllText(Path.Combine(directory, "Data", "reading", "drafts.json")));
    var checkedDrafts = 0;
    foreach (var draft in drafts.RootElement.EnumerateArray())
    {
        var text = draft.GetProperty("original").GetString();
        if (string.IsNullOrWhiteSpace(text)) continue;
        var report = publishedChecker.Check([text]);
        Require(report.Marks.Count == 0,
            $"Неожиданные отметки в {draft.GetProperty("slug").GetString()}: {string.Join(", ", report.Issues.Select(item => item.Word))}.");
        checkedDrafts++;
    }
    Require(checkedDrafts >= 8, "Недостаточно реальных текстов для проверки.");
    Console.WriteLine($"Published Firefox dictionary checks passed ({checkedDrafts} real texts).");
    return;
}
if (args.Length != 0) throw new ArgumentException("Usage: SpellcheckChecks [--published <directory>]");

var checker = new OssetianSpellChecker(
    new TestEnvironment(Path.Combine(AppContext.BaseDirectory, "fixtures")),
    NullLogger<OssetianSpellChecker>.Instance);

Check("Известное слово", "фӕндыр", 0);
Check("Известное слово с заглавной буквы", "Фӕндыр", 0);
Check("Латинская æ нормализуется", "фæндыр", 0);
Check("Пунктуация и несколько слов", "фӕндыр, къӕбиц! рӕсугъд?", 0);
Check("Дефисное слово", "фӕндыр-къӕбиц", 0);
Check("Слово из проектного списка", "кӕ ысты", 0);
Check("Неизвестное слово", "фӕндырр", 1);
Check("Неизвестное слово среди известных", "фӕндыр ззз", 1);
Check("Повтор не дублируется", "фӕндырр фӕндырр", 1);

var repeated = checker.Check(["фӕндырр", "фӕндырр"]);
Require(repeated.Issues.Count == 1, $"Повтор между текстами: ожидалось одно слово, получено {repeated.Issues.Count}.");
Require(repeated.Marks.Count == 2, $"Позиции между текстами: ожидалось 2, получено {repeated.Marks.Count}.");
Require(repeated.Marks[0].Text == 0 && repeated.Marks[1].Text == 1, "Номера текстов в позициях ошибок не совпадают.");

var manyUnknown = string.Join(' ', Enumerable.Range(0, 60)
    .Select(index => "ззз" + new string((char)('а' + index % 32), index / 32 + 1)));
var limited = checker.Check([manyUnknown]);
Require(limited.Issues.Count == 50, $"Ограничение количества слов: ожидалось 50, получено {limited.Issues.Count}.");

var manyMarks = string.Join(' ', Enumerable.Range(0, 600)
    .Select(index => "ззз" + new string((char)('а' + index % 32), index / 32 + 1)));
Require(checker.Check([manyMarks]).Marks.Count == 500, "Ограничение количества позиций не сработало.");

var issue = checker.Check(["фӕндырр"]).Issues.Single();
Require(issue.Suggestions.Count > 0, "Для неизвестного слова не предложены варианты.");
var longIssue = checker.Check([new string('а', 200)]).Issues.Single();
Require(longIssue.Suggestions.Count == 0, "Для очень длинного слова не должны строиться подсказки.");

var markedText = "фӕндырр, фӕндыр, ззз";
var marks = checker.Check([markedText]).Marks;
Require(marks.Count == 2, $"Позиции ошибок: ожидалось 2, получено {marks.Count}.");
Require(markedText.Substring(marks[0].Start, marks[0].Length) == "фӕндырр", "Первая позиция указывает на неверное слово.");
Require(markedText.Substring(marks[1].Start, marks[1].Length) == "ззз", "Вторая позиция указывает на неверное слово.");

var latinMarks = checker.Check(["фæндырр фæндыр"]).Marks;
Require(latinMarks.Count == 1, "Позиции с латинской æ: ожидалась одна ошибка.");
Require(latinMarks[0] is { Start: 0, Length: 7 }, "Позиция с латинской æ не совпадает с исходным текстом.");

var missingRoot = Path.Combine(Path.GetTempPath(), "spellcheck-missing-" + Guid.NewGuid().ToString("N"));
Directory.CreateDirectory(missingRoot);
try
{
    var missing = new OssetianSpellChecker(
        new TestEnvironment(missingRoot),
        NullLogger<OssetianSpellChecker>.Instance);
    var missingReport = missing.Check(["фӕндырр"]);
    Require(missingReport.Issues.Count == 0 && missingReport.Marks.Count == 0, "Без словаря проверка должна быть отключена.");
}
finally
{
    Directory.Delete(missingRoot, recursive: true);
}

try
{
    checker.Check(["фӕндырр"], new CancellationToken(canceled: true));
    throw new Exception("Отмена проверки не сработала.");
}
catch (OperationCanceledException)
{
}

Console.WriteLine("Spellcheck checks passed.");

void Check(string name, string text, int expected)
{
    var issues = checker.Check([text]).Issues;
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
