using IronLanguage.Web.Services;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Logging.Abstractions;

namespace IronLanguage.Tests;

public sealed class SpellcheckTests
{
    private readonly OssetianSpellChecker _checker = CreateChecker();

    [Theory]
    [InlineData("фӕндыр", 0)]
    [InlineData("Фӕндыр", 0)]
    [InlineData("фӕндыр, къӕбиц! рӕсугъд?", 0)]
    [InlineData("фӕндыр-къӕбиц", 0)]
    [InlineData("фӕндырр", 1)]
    [InlineData("фӕндыр ззз", 1)]
    [InlineData("фӕндырр фӕндырр", 1)]
    [InlineData("кӕ ысты", 0)]
    public void ChecksKnownAndUnknownWords(string text, int expectedIssues)
    {
        var report = _checker.Check([text]);

        Assert.Equal(expectedIssues, report.Issues.Count);
    }

    [Fact]
    public void LatinAeIsNormalizedButMarksKeepOriginalPositions()
    {
        const string text = "фæндырр фæндыр";

        var report = _checker.Check([text]);

        var mark = Assert.Single(report.Marks);
        Assert.Equal(0, mark.Text);
        Assert.Equal(0, mark.Start);
        Assert.Equal(7, mark.Length);
        Assert.Equal("фæндырр", text.Substring(mark.Start, mark.Length));
    }

    [Fact]
    public void IssuesAreDeduplicatedAcrossTextsButMarksAreNot()
    {
        var report = _checker.Check(["фӕндырр", "фӕндырр"]);

        Assert.Single(report.Issues);
        Assert.Equal(2, report.Marks.Count);
        Assert.Equal(0, report.Marks[0].Text);
        Assert.Equal(1, report.Marks[1].Text);
    }

    [Fact]
    public void ReportsSuggestionsForUnknownWord()
    {
        var issue = Assert.Single(_checker.Check(["фӕндырр"]).Issues);

        Assert.NotEmpty(issue.Suggestions);
    }

    [Fact]
    public void LimitsIssuesToFifty()
    {
        var text = string.Join(' ', Enumerable.Range(0, 60)
            .Select(index => "ззз" + new string((char)('а' + index % 32), index / 32 + 1)));

        Assert.Equal(50, _checker.Check([text]).Issues.Count);
    }

    [Fact]
    public void LimitsMarksToFiveHundred()
    {
        var text = string.Join(' ', Enumerable.Range(0, 600).Select(index => $"ззз{index}"));

        Assert.Equal(500, _checker.Check([text]).Marks.Count);
    }

    [Fact]
    public void DoesNotBuildSuggestionsForVeryLongTokens()
    {
        var issue = Assert.Single(_checker.Check([new string('а', 200)]).Issues);

        Assert.Empty(issue.Suggestions);
    }

    [Fact]
    public void HonorsCancellation()
    {
        var canceled = new CancellationToken(canceled: true);

        Assert.Throws<OperationCanceledException>(() =>
        {
            _checker.Check(["фӕндырр"], canceled);
        });
    }

    [Fact]
    public void MissingDictionaryDisablesCheckWithoutThrowing()
    {
        var root = Path.Combine(Path.GetTempPath(), "spellcheck-missing-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        try
        {
            var checker = new OssetianSpellChecker(
                new TestEnvironment(root),
                NullLogger<OssetianSpellChecker>.Instance);

            var report = checker.Check(["фӕндырр"]);

            Assert.Empty(report.Issues);
            Assert.Empty(report.Marks);
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    private static OssetianSpellChecker CreateChecker() =>
        new(
            new TestEnvironment(Path.Combine(AppContext.BaseDirectory, "fixtures")),
            NullLogger<OssetianSpellChecker>.Instance);

    private sealed class TestEnvironment(string root) : IWebHostEnvironment
    {
        public string ApplicationName { get; set; } = "IronLanguage.Tests";
        public IFileProvider WebRootFileProvider { get; set; } = new NullFileProvider();
        public string WebRootPath { get; set; } = Path.Combine(root, "wwwroot");
        public string EnvironmentName { get; set; } = "Development";
        public string ContentRootPath { get; set; } = root;
        public IFileProvider ContentRootFileProvider { get; set; } = new PhysicalFileProvider(root);
    }
}
