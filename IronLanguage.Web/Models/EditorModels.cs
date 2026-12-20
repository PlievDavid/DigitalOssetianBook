using System.Text.Json;
using IronLanguage.Db;
using IronLanguage.Web.Services;
using Microsoft.AspNetCore.Http;

namespace IronLanguage.Web.Models;

public sealed class EditorFormModel
{
    public string Kind { get; set; } = "";
    public Guid? ContentId { get; set; }
    public Guid? RevisionId { get; set; }
    public string Ossetian { get; set; } = "";
    public string Russian { get; set; } = "";
    public string Example { get; set; } = "";
    public string? ExampleRussian { get; set; }
    public string LiteraryTranslation { get; set; } = "";
    public bool TranslationReviewed { get; set; }
    public string IllustrationsJson { get; set; } = "[]";
    public string ExerciseIllustrationsJson { get; set; } = "[]";
    public IFormFile? InteriorImage { get; set; }
    public Guid? IllustrationChapterId { get; set; }
    public int IllustrationAfterLine { get; set; }
    public string IllustrationDescription { get; set; } = "";
    public string Authors { get; set; } = "";
    public string Difficulty { get; set; } = "";
    public string? ExistingCoverImagePath { get; set; }
    public string CoverBackground { get; set; } = "#E6EDDC";
    public string CoverTextColor { get; set; } = "#173F31";
    public string CoverAccent { get; set; } = "#7D9568";
    public string CoverFont { get; set; } = "onest";
    public string CoverPattern { get; set; } = "none";
    public string CoverPatternArea { get; set; } = "corner";
    public string RussianPrompt { get; set; } = "";
    public string OssetianAnswer { get; set; } = "";
    public string TokensText { get; set; } = "";
    public string TranslationDistractorsText { get; set; } = "";
    public bool AutoLinkWords { get; set; } = true;
    public string AlternativesText { get; set; } = "";
    public string DistractorsText { get; set; } = "";
    public string ListeningOptionsText { get; set; } = "";
    public string[] ListeningOptions { get; set; } = [];
    public int CorrectOption { get; set; }
    public int[] CorrectOptions { get; set; } = [];
    public string Transcript { get; set; } = "";
    public string Explanation { get; set; } = "";
    public string WordIdsCsv { get; set; } = "";
    public string ChaptersJson { get; set; } = "[]";
    public string DialogueTitle { get; set; } = "";
    public string? Dialect { get; set; }
    public int Level { get; set; } = 1;
    public string DialogueFormat { get; set; } = "chat";
    public string? ComicPlayerText { get; set; }
    public string CharactersText { get; set; } = "";
    public string LinesText { get; set; } = "";
    public string TurnsText { get; set; } = "";
    public string MatchingTitle { get; set; } = "";
    public string PairsText { get; set; } = "";
    public string PictureTitle { get; set; } = "";
    public string PicturePath { get; set; } = "";
    public string? PictureCaption { get; set; }
    public string? ExistingPicturePath { get; set; }
    public IFormFile? PictureImage { get; set; }
    public string PictureWord { get; set; } = "";
    public string PictureMode { get; set; } = "choice";
    public string PictureDistractor1 { get; set; } = "";
    public string PictureDistractor2 { get; set; } = "";
    public string GrammarTitle { get; set; } = "";
    public string GrammarPrompt { get; set; } = "";
    public string GrammarBlank { get; set; } = "___";
    public string GrammarCorrect { get; set; } = "";
    public string GrammarRule { get; set; } = "";
    public string GrammarDistractor1 { get; set; } = "";
    public string GrammarDistractor2 { get; set; } = "";
    public string GrammarDistractor3 { get; set; } = "";
    public string GroupingTitle { get; set; } = "";
    public string GroupingGroupsText { get; set; } = "";
    public string GroupingWordsText { get; set; } = "";
    public string? ExistingAudioPath { get; set; }
    public IFormFile? Audio { get; set; }
    public string? VideoFile { get; set; }

    // A single-line HTML input drops CR/LF without telling the author.
    public static bool HasLineBreak(string? value) => value.AsSpan().IndexOfAny("\r\n\v\f\u0085\u2028\u2029") >= 0;

    public static EditorFormModel FromPayload(string kind, string json, Guid? contentId = null, Guid? revisionId = null, string? dialect = null)
    {
        var model = new EditorFormModel { Kind = kind, ContentId = contentId, RevisionId = revisionId, Dialect = dialect };
        var options = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        if (kind == "word")
        {
            var p = JsonSerializer.Deserialize<WordMaterial>(json, options)!;
            model.Ossetian = OssetianText.FixAe(p.Ossetian); model.Russian = p.Russian; model.Example = p.Example; model.ExampleRussian = p.ExampleRussian; model.ExistingAudioPath = p.AudioPath;
        }
        else if (kind is "audio" or "video" or "translation")
        {
            var p = JsonSerializer.Deserialize<ExerciseMaterial>(json, options)!;
            model.RussianPrompt = p.RussianPrompt; model.OssetianAnswer = p.OssetianAnswer;
            if (kind == "video") model.VideoFile = p.AudioPath;
            if (kind is "audio" or "video") model.TokensText = OssetianText.FixAe(string.Join(' ', p.Tokens));
            else
            {
                var remaining = p.OssetianAnswer.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)
                    .GroupBy(LearningService.Normalize).ToDictionary(group => group.Key, group => group.Count());
                var distractors = new List<string>();
                foreach (var token in p.Tokens)
                {
                    var key = LearningService.Normalize(token);
                    if (remaining.TryGetValue(key, out var count) && count > 0) remaining[key] = count - 1;
                    else distractors.Add(token);
                }
                model.TranslationDistractorsText = distractors.Any(word => word.Contains(','))
                    ? string.Join('\n', distractors) + "\n"
                    : string.Join(", ", distractors);
            }
            model.AutoLinkWords = false;
            model.AlternativesText = string.Join('\n', p.Alternatives);
            model.DistractorsText = string.Join('\n', (p.Distractors ?? []).Select(d => string.Join(" | ", d)));
            model.Explanation = p.Explanation; model.WordIdsCsv = string.Join(',', p.WordIds); model.ExistingAudioPath = p.AudioPath;
            model.ExerciseIllustrationsJson = JsonSerializer.Serialize(p.Illustrations, options);
        }
        else if (kind is ("listening" or "choice"))
        {
            var p = JsonSerializer.Deserialize<ListeningMaterial>(json, options)!;
            model.RussianPrompt = p.Question; model.ListeningOptions = p.Options;
            model.CorrectOption = p.CorrectOption + 1;
            model.CorrectOptions = p.CorrectOptions is { Length: > 0 } ? p.CorrectOptions.Select(i => i + 1).ToArray() : [model.CorrectOption]; model.Transcript = p.Transcript;
            model.Explanation = p.Explanation; model.ExistingAudioPath = p.AudioPath;
            model.ExerciseIllustrationsJson = JsonSerializer.Serialize(p.Illustrations, options);
        }
        else if (kind == "book")
        {
            var p = JsonSerializer.Deserialize<BookMaterial>(json, options)!;
            model.Russian = p.Title; model.Example = p.Description;
            model.LiteraryTranslation = p.LiteraryTranslation;
            model.TranslationReviewed = false;
            model.IllustrationsJson = JsonSerializer.Serialize(p.Illustrations ?? [], options);
            model.Authors = p.Authors; model.Difficulty = p.Difficulty; model.ExistingCoverImagePath = p.CoverImagePath;
            var cover = BookCoverDesign.IsValid(p.CoverDesign) ? p.CoverDesign! : BookCoverDesign.ForTitle(p.Title);
            model.CoverBackground = cover.Background; model.CoverTextColor = cover.TextColor;
            model.CoverAccent = cover.Accent; model.CoverFont = cover.Font; model.CoverPattern = cover.Pattern;
            model.CoverPatternArea = cover.PatternArea;
            var chapters = p.Chapters;
            if (chapters.Length == 1 && !string.IsNullOrEmpty(p.LiteraryTranslation))
            {
                if (string.IsNullOrEmpty(chapters[0].Translation)) chapters = [chapters[0] with { Translation = p.LiteraryTranslation }];
                if (chapters[0].Translation == p.LiteraryTranslation) model.LiteraryTranslation = "";
            }
            model.ChaptersJson = JsonSerializer.Serialize(chapters, options);
        }
        else if (kind == "dialogue")
        {
            var p = JsonSerializer.Deserialize<DialogueMaterial>(json, options)!;
            var names = p.Characters.ToDictionary(x => x.Id, x => x.Name);
            model.DialogueTitle = p.Title; model.Dialect = p.Dialect; model.Level = p.Level;
            static string CharacterText(DialogueCharacter actor) => actor.Portrait is null
                ? $"{actor.Name} | {actor.Color}" : $"{actor.Name} | {actor.Color} | {actor.Portrait}";
            if (p.Player is not null)
            {
                model.DialogueFormat = "comic";
                model.ComicPlayerText = CharacterText(p.Player);
            }
            model.CharactersText = string.Join('\n', p.Characters.Select(CharacterText));
            model.LinesText = string.Join('\n', p.Lines.Select(x =>
                $"{(x.CharacterId == Services.DialogueScript.StudentId ? Services.DialogueScript.StudentName : names.GetValueOrDefault(x.CharacterId, "?"))}: {x.Text}"));
            model.TurnsText = string.Join('\n', p.Turns.Select(x =>
                $"{x.LineNumber} | {x.Kind} | {string.Join("; ", x.References)} | {string.Join("; ", x.Options)} | {x.HintThreshold} | {(x.Skippable ? "да" : "нет")}"));
            model.ExerciseIllustrationsJson = JsonSerializer.Serialize(p.Illustrations, options);
        }
        else if (kind == "matching")
        {
            var p = JsonSerializer.Deserialize<MatchingMaterial>(json, options)!;
            model.MatchingTitle = p.Title;
            model.PairsText = string.Join('\n', p.Pairs.Select(x => $"{x.Left} | {x.Right}"));
            model.DistractorsText = string.Join('\n', p.Distractors);
            model.WordIdsCsv = string.Join(',', p.WordIds);
            model.ExerciseIllustrationsJson = JsonSerializer.Serialize(p.Illustrations, options);
        }
        else if (kind == "picture")
        {
            var p = JsonSerializer.Deserialize<PictureMaterial>(json, options)!;
            model.PictureCaption = p.Caption;
            model.PictureTitle = p.Title;
            model.PicturePath = p.PicturePath;
            model.ExistingPicturePath = p.PicturePath;
            model.PictureWord = p.Word;
            model.PictureMode = p.Mode;
            model.PictureDistractor1 = p.Distractors.ElementAtOrDefault(0) ?? "";
            model.PictureDistractor2 = p.Distractors.ElementAtOrDefault(1) ?? "";
            model.WordIdsCsv = string.Join(',', p.WordIds);
        }
        else if (kind == "grouping")
        {
            var p = JsonSerializer.Deserialize<GroupingMaterial>(json, options)!;
            model.GroupingTitle = p.Title;
            model.GroupingGroupsText = string.Join('\n', p.Groups);
            model.GroupingWordsText = string.Join('\n', p.Words.Select(x => $"{x.Text} | {x.Group + 1}"));
            model.WordIdsCsv = string.Join(',', p.WordIds);
            model.ExerciseIllustrationsJson = JsonSerializer.Serialize(p.Illustrations, options);
        }
        else if (kind == "grammar")
        {
            var p = JsonSerializer.Deserialize<GrammarMaterial>(json, options)!;
            model.GrammarTitle = p.Title;
            model.GrammarPrompt = p.Prompt;
            model.GrammarBlank = p.Blank;
            model.GrammarCorrect = p.Correct;
            model.GrammarRule = p.Rule;
            model.GrammarDistractor1 = p.Distractors.ElementAtOrDefault(0) ?? "";
            model.GrammarDistractor2 = p.Distractors.ElementAtOrDefault(1) ?? "";
            model.GrammarDistractor3 = p.Distractors.ElementAtOrDefault(2) ?? "";
            model.WordIdsCsv = string.Join(',', p.WordIds);
            model.ExerciseIllustrationsJson = JsonSerializer.Serialize(p.Illustrations, options);
        }
        return model;
    }
}

public sealed record EditorIndexModel(List<EditorItem> Items);

public sealed class EditorPreviewModel
{
    public string? Dialect { get; init; }
    public string Kind { get; init; } = "";
    public Guid ContentId { get; init; }
    public Guid? RevisionId { get; init; }
    public int Version { get; init; }
    public bool Published { get; init; }
    public bool Historical { get; init; }
    public string? Error { get; set; }
    public WordMaterial? Word { get; init; }
    public ExerciseMaterial? Exercise { get; init; }
    public ListeningMaterial? Listening { get; init; }
    public BookMaterial? Book { get; init; }
    public DialogueMaterial? Dialogue { get; init; }
    public MatchingMaterial? Matching { get; init; }
    public PictureMaterial? Picture { get; init; }
    public GrammarMaterial? Grammar { get; init; }
    public GroupingMaterial? Grouping { get; init; }
    public List<ContentRevision> History { get; init; } = [];
    public Dictionary<Guid, WordEntry> Words { get; init; } = [];
}
