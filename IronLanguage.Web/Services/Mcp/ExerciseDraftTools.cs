using System.ComponentModel;
using System.Text.Json;
using IronLanguage.Db;
using ModelContextProtocol;
using ModelContextProtocol.Server;

namespace IronLanguage.Web.Services.Mcp;

public sealed record DraftResult(Guid DraftId, string Kind, string PreviewUrl, string Status, string NextStep);

[McpServerToolType]
public sealed class ExerciseDraftTools(IEditorRepository editor, IHttpContextAccessor http, McpEndpoint endpoint)
{
    private const string Translation = "create_translation_draft";
    private const string Choice = "create_choice_draft";
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    internal static bool Allows(string tool, string key) => tool switch
    {
        Translation => key is "russianPrompt" or "ossetianAnswer" or "distractors" or "explanation",
        Choice => key is "question" or "options" or "correctOptions" or "explanation",
        _ => false
    };

    [McpServerTool(Name = Translation, Title = "Собери фразу", UseStructuredContent = true,
        ReadOnly = false, Destructive = false, Idempotent = false, OpenWorld = false)]
    [Description("Создаёт личный черновик «Собери фразу» из проверенной пары фраз. Не придумывайте переводы. Не публикует задание.")]
    public Task<DraftResult> CreateTranslationDraft(
        [Description("Подсказка на русском, до 500 символов.")] string russianPrompt,
        [Description("Подтверждённая осетинская фраза. Вместе с лишними словами нужно 2–30 вариантов.")] string ossetianAnswer,
        CancellationToken ct,
        [Description("Необязательные лишние слова, каждое до 80 символов.")] string[]? distractors = null,
        string? explanation = null)
    {
        var prompt = Required(russianPrompt, 500);
        var answer = Required(ossetianAnswer, 2500);
        var phrase = answer.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
        var extra = (distractors ?? []).Select(x => Required(x, 80)).ToArray();
        if (phrase.Length + extra.Length is < 2 or > 30 || phrase.Any(x => x.Length > 80) ||
            extra.Any(x => x.Any(char.IsWhiteSpace) || x.Contains(',')))
            throw new McpException("Проверьте фразу: нужно от 2 до 30 слов длиной до 80 символов. Лишние слова передайте по одному.");
        return Save("translation", new ExerciseMaterial("translation", prompt, string.Join(' ', phrase),
            [.. phrase, .. extra], [], Explanation(explanation), [], null), ct);
    }

    [McpServerTool(Name = Choice, Title = "Выбор варианта ответа", UseStructuredContent = true,
        ReadOnly = false, Destructive = false, Idempotent = false, OpenWorld = false)]
    [Description("Создаёт личный черновик вопроса с одним или несколькими правильными ответами. Используйте подтверждённые материалы. Публикация недоступна.")]
    public Task<DraftResult> CreateChoiceDraft(
        [Description("Вопрос до 500 символов.")] string question,
        [Description("От 2 до 8 разных вариантов, каждый до 300 символов.")] string[] options,
        [Description("Номера правильных вариантов, начиная с 1.")] int[] correctOptions,
        CancellationToken ct, string? explanation = null)
    {
        var prompt = Required(question, 500);
        var answers = (options ?? []).Select(x => Required(x, 300)).ToArray();
        if (correctOptions is not { Length: > 0 } ||
            correctOptions.Any(n => n < 1 || n > answers.Length) || correctOptions.Distinct().Count() != correctOptions.Length ||
            !ListeningService.IsValidOptions(answers, correctOptions[0] - 1))
            throw new McpException("Нужны 2–8 разных ответов и хотя бы один правильный номер без повторов. Нумерация с 1.");
        var indices = correctOptions.Order().Select(n => n - 1).ToArray();
        return Save("choice", new ListeningMaterial(prompt, answers, indices[0], "", Explanation(explanation), null, indices), ct);
    }

    private static string Required(string? value, int limit)
    {
        if (string.IsNullOrWhiteSpace(value) || value.Length > limit || value.Contains('\0'))
            throw new McpException($"Проверьте текст: от 1 до {limit} символов, без нулевых символов.");
        return OssetianText.FixAe(value.Trim());
    }

    private static string Explanation(string? value) => string.IsNullOrWhiteSpace(value) ? "" : Required(value, 1000);

    private async Task<DraftResult> Save<T>(string kind, T material, CancellationToken ct)
    {
        var user = http.HttpContext?.User;
        if (user?.Identity?.AuthenticationType != McpKeyAuthentication.SchemeName || user.UserId() is not Guid owner)
            throw new McpException("Нужен ключ автора.");
        var id = await editor.Create(kind, JsonSerializer.Serialize(material, JsonOptions), ct, owner, fromMcp: true);
        return new(id, kind, $"{endpoint.Origin}/editor/{kind}/{id}/preview", "draft",
            "Откройте предпросмотр под своей учётной записью редактора и лично проверьте задание до публикации.");
    }
}
