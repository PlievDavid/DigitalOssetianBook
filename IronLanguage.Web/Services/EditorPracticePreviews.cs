using System.Text.Json;
using IronLanguage.Db;
using IronLanguage.Web.Controllers;
using IronLanguage.Web.Models;
using Microsoft.Extensions.DependencyInjection;

namespace IronLanguage.Web.Services;

public sealed class EditorPracticePreviews(ICatalogRepository catalog, IProgressRepository progress, DictionaryService dictionary,
    [FromKeyedServices("editor-preview")] GuestLearningStore store)
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private readonly GrammarService grammars = new(catalog, store);
    private readonly PictureService pictures = new(catalog, store);
    private readonly GroupingService groups = new(catalog, store);
    private readonly ListeningService listening = new(catalog, progress, store);
    private readonly DialogueService dialogues = new(catalog, progress, store);

    public static bool Supports(string kind) => kind is "grammar" or "picture" or "grouping" or "listening" or "choice" or "dialogue";

    public async Task<object?> Start(string kind, Guid id, int version, string json, Guid owner, CancellationToken ct)
    {
        var sessionId = Guid.NewGuid();
        switch (kind)
        {
            case "grammar":
                var grammar = Parse<GrammarMaterial>(json);
                var board = await grammars.Start(owner, sessionId, id, version, grammar.Title, grammar, ct);
                var (sentence, meanings) = await GrammarDictionary.Enrich(dictionary, board.Sentence, ct);
                return board with { Sentence = sentence, Dictionary = meanings };
            case "picture":
                var picture = Parse<PictureMaterial>(json);
                return await pictures.Start(owner, sessionId, id, version, picture.Title, picture, ct);
            case "grouping":
                var grouping = Parse<GroupingMaterial>(json);
                return await groups.Start(owner, sessionId, id, version, grouping.Title, grouping, ct);
            case "choice":
            case "listening":
                var recording = Parse<ListeningMaterial>(json);
                var exercise = new Exercise
                {
                    Id = id, Version = version, Kind = kind, RussianPrompt = recording.Question,
                    AudioPath = recording.AudioPath, IllustrationsJson = IllustrationMedia.Serialize(recording.Illustrations), OptionsJson = JsonSerializer.Serialize(recording.Options),
                    CorrectOption = recording.CorrectOption, AlternativesJson = JsonSerializer.Serialize(recording.CorrectOptions ?? []), Transcript = recording.Transcript, Explanation = recording.Explanation
                };
                if (ListeningService.CreateSnapshot(exercise, Guid.Empty, kind) is not { } attempt) return null;
                store.Add(owner, attempt.Id, attempt);
                return new { attemptId = attempt.Id, card = ListeningService.Card(attempt) };
            case "dialogue":
                var dialogue = Parse<DialogueMaterial>(json);
                var session = DialogueService.CreateSnapshot(new Dialogue
                {
                    Id = id, Version = version, Title = dialogue.Title, ScriptJson = json
                }, Guid.Empty);
                store.Add(owner, session.Id, session);
                return await Enrich(DialogueService.View(session), ct);
            default:
                return null;
        }
    }

    public async Task<object?> Check(string kind, Guid owner, Guid sessionId, JsonElement input, CancellationToken ct)
    {
        switch (kind)
        {
            case "grammar":
                var grammar = Parse<GrammarCheckInput>(input);
                var result = await grammars.Check(owner, sessionId, grammar.OptionIndex, grammar.SubmissionId, ct);
                if (result is null) return null;
                var (sentence, meanings) = await GrammarDictionary.Enrich(dictionary, result.Sentence, ct);
                return result with { Sentence = sentence, Dictionary = meanings };
            case "picture":
                var picture = Parse<PictureCheckInput>(input);
                return await pictures.Check(owner, sessionId, picture.OptionIndex, picture.Answer, ct);
            case "grouping":
                var group = Parse<GroupingCheckInput>(input);
                return await groups.Check(owner, sessionId, group.WordIndex, group.GroupIndex, ct);
            case "choice":
                return await listening.AnswerGuest(owner, sessionId, Parse<ChoiceAnswerInput>(input).OptionIndices ?? [], ct, kind);
            case "listening":
                var option = Parse<ListeningInput>(input).OptionIndex ?? throw new ArgumentException("Выберите вариант ответа.");
                return await listening.AnswerGuest(owner, sessionId, option, ct, kind);
            case "dialogue":
                var turn = Parse<DialogueAnswerInput>(input);
                var reply = await dialogues.AnswerGuest(owner, sessionId, turn, ct);
                if (reply is null) return null;
                var (lines, entries) = await EnrichLines(reply.Lines, ct);
                return reply with { Lines = lines, Dictionary = entries };
            default:
                return null;
        }
    }

    public async Task<DialogueSessionView?> DialogueSession(Guid owner, Guid sessionId, CancellationToken ct) =>
        await dialogues.GetGuestSession(owner, sessionId, ct) is { } view ? await Enrich(view, ct) : null;

    private async Task<DialogueSessionView> Enrich(DialogueSessionView view, CancellationToken ct)
    {
        var (lines, entries) = await EnrichLines(view.Lines, ct);
        return view with { Lines = lines, Dictionary = entries };
    }

    private async Task<(DialogueLineView[] Lines, DialogueMeaningView[] Entries)> EnrichLines(DialogueLineView[] lines, CancellationToken ct)
    {
        var matches = await dictionary.Matches(lines.SelectMany(line => line.Words).Select(word => word.Text), ct);
        var matched = DialogueDictionary.WithMatches(lines, matches);
        return (matched, DialogueDictionary.Meanings(await dictionary.Meanings(DialogueDictionary.SenseIds(matched), ct)));
    }

    private static T Parse<T>(string json) where T : class =>
        JsonSerializer.Deserialize<T>(json, JsonOptions) ?? throw new JsonException();

    private static T Parse<T>(JsonElement json) where T : class =>
        json.Deserialize<T>(JsonOptions) ?? throw new JsonException();

    private sealed record ListeningInput(int? OptionIndex);
}
