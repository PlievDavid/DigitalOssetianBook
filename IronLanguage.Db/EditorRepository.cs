using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;

namespace IronLanguage.Db;

public sealed record DictionaryMatch(Guid SenseId, bool Approximate);
public sealed record MaterialToken(string Text, Guid? WordId, DictionaryMatch[]? Matches = null);
public sealed record MaterialChapter(Guid Id, int Number, string Title, MaterialToken[] Tokens, string Translation = "");
public sealed record ReadingIllustration(Guid ChapterId, int AfterLine, string ImagePath, string Description);
public sealed record IllustrationMedia(string File, string Caption = "", string Alt = "", string? Alignment = null)
{
    private static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web);
    public static IllustrationMedia[] Parse(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return [];
        try { return JsonSerializer.Deserialize<IllustrationMedia[]>(json, Options) ?? []; }
        catch (JsonException) { return []; }
    }
    private sealed record Payload(IllustrationMedia[]? Illustrations);
    public static IllustrationMedia[] FromPayload(string json)
    {
        try { return JsonSerializer.Deserialize<Payload>(json, Options)?.Illustrations ?? []; }
        catch (JsonException) { return []; }
    }
    public static string Serialize(IllustrationMedia[] items) => JsonSerializer.Serialize(items, Options);
}
public sealed record WordMaterial(string Ossetian, string Russian, string Example, string? AudioPath, string? ExampleRussian = null);
public sealed record ExerciseMaterial(string Kind, string RussianPrompt, string OssetianAnswer, string[] Tokens, string[] Alternatives, string Explanation, Guid[] WordIds, string? AudioPath, string[][]? Distractors = null)
{
    public IllustrationMedia[] Illustrations { get; init; } = [];
}
public sealed record ListeningMaterial(string Question, string[] Options, int CorrectOption, string Transcript, string Explanation, string? AudioPath, int[]? CorrectOptions = null)
{
    public IllustrationMedia[] Illustrations { get; init; } = [];
}
public sealed record BookMaterial(string Title, string Description, MaterialChapter[] Chapters, string LiteraryTranslation = "",
    string Authors = "", string Difficulty = "", string? CoverImagePath = null,
    ReadingIllustration[]? Illustrations = null, bool TranslationReviewed = true, BookCoverDesign? CoverDesign = null);
public sealed record DialogueCharacter(string Id, string Name, string Color,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Portrait = null);
public sealed record DialogueLine(int Number, string CharacterId, string Text, string? AudioPath = null);
public sealed record DialogueTurn(int LineNumber, string Kind, string[] References, string[] Options, int HintThreshold, bool Skippable);
public sealed record DialogueMaterial(string Title, string Dialect, int Level, DialogueCharacter[] Characters, DialogueLine[] Lines, DialogueTurn[] Turns,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] DialogueCharacter? Player = null)
{
    public IllustrationMedia[] Illustrations { get; init; } = [];
}
    public sealed record MatchingPair(string Left, string Right);
    public sealed record MatchingMaterial(string Title, MatchingPair[] Pairs, string[] Distractors, Guid[] WordIds)
    {
        public IllustrationMedia[] Illustrations { get; init; } = [];
    }
    public sealed record PictureMaterial(string Title, string PicturePath, string Word, string Mode, string[] Distractors, Guid[] WordIds)
    {
        public string? Caption { get; init; }
    }
    public sealed record GrammarMaterial(string Title, string Prompt, string Blank, string Correct, string Rule, string[] Distractors, Guid[] WordIds)
    {
        public IllustrationMedia[] Illustrations { get; init; } = [];
    }
public sealed record GroupingWord(string Text, int Group);
public sealed record GroupingMaterial(string Title, string[] Groups, GroupingWord[] Words, Guid[] WordIds)
{
    public IllustrationMedia[] Illustrations { get; init; } = [];
}
public sealed record EditorItem(string Kind, Guid Id, string Title, bool Published, int Version, Guid? PendingRevisionId, bool Archived, DateTimeOffset? PublishedAt = null, string? Dialect = null, string? PendingDialect = null,
    string? Detail = null, ExerciseHeading? PendingHeading = null, bool FromMcp = false);
public sealed record EditorMaterial(string Kind, Guid Id, bool Published, int Version, string PayloadJson,
    Guid? McpCreatorId = null, [property: System.Text.Json.Serialization.JsonIgnore] Guid? McpReviewNonce = null);
public enum ArchiveDeletionResult { Deleted, Unavailable, InUse, Forbidden }

public interface IEditorRepository
{
    Task<List<EditorItem>> Items(CancellationToken ct = default);
    Task<EditorMaterial?> Material(string kind, Guid id, CancellationToken ct = default);
    Task<Guid> Create(string kind, string payloadJson, CancellationToken ct = default, Guid? owner = null, string? dialect = null, bool fromMcp = false);
    Task<bool> UpdateDraft(string kind, Guid id, string payloadJson, CancellationToken ct = default, string? dialect = null);
    Task<bool> PublishDraft(string kind, Guid id, Guid editorId, CancellationToken ct = default, Guid? mcpReviewNonce = null);
    Task<ContentRevision?> Revision(Guid id, CancellationToken ct = default);
    Task<List<ContentRevision>> History(string kind, Guid id, CancellationToken ct = default);
    Task<Guid?> StartRevision(string kind, Guid id, Guid editorId, CancellationToken ct = default);
    Task<bool> UpdateRevision(Guid id, string payloadJson, CancellationToken ct = default, string? dialect = null);
    Task<bool> PublishRevision(Guid id, CancellationToken ct = default, Guid? editorId = null, Guid? mcpReviewNonce = null);
    Task<bool> DeleteDraft(string kind, Guid id, CancellationToken ct = default);
    Task<ArchiveDeletionResult> DeleteArchived(string kind, Guid id, Guid editorId, bool isAdmin, CancellationToken ct = default);
    Task<bool> DeleteRevision(Guid id, CancellationToken ct = default);
    Task<bool> SetArchived(string kind, Guid id, bool archived, CancellationToken ct = default);
}

public sealed class EfEditorRepository(AdamDbContext db) : IEditorRepository
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public async Task<List<EditorItem>> Items(CancellationToken ct = default)
    {
        var words = await db.Words.AsNoTracking().Where(x => x.DictionarySenseId == null && x.PersonalOwnerId == null).ToListAsync(ct);
        var exercises = await db.Exercises.AsNoTracking().ToListAsync(ct);
        var books = await db.Books.AsNoTracking().ToListAsync(ct);
        var dialogues = await db.Dialogues.AsNoTracking().ToListAsync(ct);
        var matchings = await db.Matchings.AsNoTracking().ToListAsync(ct);
        var pictures = await db.PictureMatchings.AsNoTracking().ToListAsync(ct);
        var grammars = await db.Grammars.AsNoTracking().ToListAsync(ct);
        var groupings = await db.Groupings.AsNoTracking().ToListAsync(ct);
        var pending = await db.ContentRevisions.AsNoTracking().Where(x => !x.Published).ToListAsync(ct);
        var publicationDates = await db.ContentRevisions.AsNoTracking().Where(x => x.Published && x.PublishedAt != null)
            .Select(x => new { x.Kind, x.ContentId, x.Version, x.PublishedAt }).ToListAsync(ct);
        var dialects = (await db.CourseMaterialAccesses.AsNoTracking().Where(x => x.Dialect != null)
            .Select(x => new { x.Kind, x.MaterialId, x.Dialect }).ToListAsync(ct))
            .ToDictionary(x => (x.Kind, x.MaterialId), x => x.Dialect);
        var drafts = pending.ToDictionary(x => x.Id);
        var pendingByItem = pending.ToLookup(x => (x.Kind, x.ContentId));
        var publishedByVersion = publicationDates.ToLookup(x => (x.Kind, x.ContentId, x.Version));
        Guid? Pending(string kind, Guid id) => pendingByItem[(kind, id)].FirstOrDefault()?.Id;
        return words.Select(x => new EditorItem("word", x.Id, x.Ossetian, x.Published, x.Version, Pending("word", x.Id), x.Archived))
            .Concat(exercises.Select(x => new EditorItem(x.Kind, x.Id, x.RussianPrompt, x.Published, x.Version, Pending(x.Kind, x.Id), x.Archived, FromMcp: x.McpCreatorId.HasValue)))
            .Concat(books.Select(x => new EditorItem("book", x.Id, x.Title, x.Published, x.Version, Pending("book", x.Id), x.Archived)))
            .Concat(dialogues.Select(x => new EditorItem("dialogue", x.Id, x.Title, x.Published, x.Version, Pending("dialogue", x.Id), x.Archived, Dialect: x.Dialect,
                Detail: ExerciseHeading.Read("dialogue", x.ScriptJson).Detail)))
            .Concat(matchings.Select(x => new EditorItem("matching", x.Id, x.Title, x.Published, x.Version, Pending("matching", x.Id), x.Archived,
                Detail: ExerciseHeading.Read("matching", x.ScriptJson).Detail)))
            .Concat(pictures.Select(x => new EditorItem("picture", x.Id, x.Title, x.Published, x.Version, Pending("picture", x.Id), x.Archived,
                Detail: ExerciseHeading.Read("picture", x.ScriptJson).Detail)))
            .Concat(grammars.Select(x => new EditorItem("grammar", x.Id, x.Title, x.Published, x.Version, Pending("grammar", x.Id), x.Archived,
                Detail: ExerciseHeading.Read("grammar", x.ScriptJson).Detail)))
            .Concat(groupings.Select(x => new EditorItem("grouping", x.Id, x.Title, x.Published, x.Version, Pending("grouping", x.Id), x.Archived,
                Detail: ExerciseHeading.Read("grouping", x.ScriptJson).Detail)))
            .Select(item => item with
            {
                PublishedAt = publishedByVersion[(item.Kind, item.Id, item.Version)].Max(x => x.PublishedAt),
                Dialect = item.Dialect ?? dialects.GetValueOrDefault((item.Kind, item.Id)),
                PendingDialect = item.PendingRevisionId is Guid revision ? ExerciseDialects.ForRevision(drafts[revision]) : null,
                PendingHeading = item.PendingRevisionId is Guid draft ? ExerciseHeading.Read(item.Kind, drafts[draft].PayloadJson) : null
            })
            .OrderBy(x => x.Title).ToList();
    }

    public async Task<EditorMaterial?> Material(string kind, Guid id, CancellationToken ct = default)
    {
        if (kind == "word")
        {
            var word = await db.Words.AsNoTracking().SingleOrDefaultAsync(x => x.Id == id && x.PersonalOwnerId == null, ct);
            return word is null ? null : new(kind, id, word.Published, word.Version, Capture(word));
        }
        if (kind is "audio" or "video" or "translation" or "listening" or "choice")
        {
            var exercise = await db.Exercises.AsNoTracking().SingleOrDefaultAsync(x => x.Id == id && x.Kind == kind, ct);
            return exercise is null ? null : new(kind, id, exercise.Published, exercise.Version, Capture(exercise), exercise.McpCreatorId, exercise.McpReviewNonce);
        }
        if (kind == "book")
        {
            var book = await db.Books.AsNoTracking().Include(x => x.Chapters).SingleOrDefaultAsync(x => x.Id == id, ct);
            return book is null ? null : new(kind, id, book.Published, book.Version, Capture(book));
        }
        if (kind == "dialogue")
        {
            var dialogue = await db.Dialogues.AsNoTracking().SingleOrDefaultAsync(x => x.Id == id, ct);
            return dialogue is null ? null : new(kind, id, dialogue.Published, dialogue.Version, Capture(dialogue));
        }
        if (kind == "matching")
        {
            var matching = await db.Matchings.AsNoTracking().SingleOrDefaultAsync(x => x.Id == id, ct);
            return matching is null ? null : new(kind, id, matching.Published, matching.Version, Capture(matching));
        }
        if (kind == "picture")
        {
            var picture = await db.PictureMatchings.AsNoTracking().SingleOrDefaultAsync(x => x.Id == id, ct);
            return picture is null ? null : new(kind, id, picture.Published, picture.Version, Capture(picture));
        }
        if (kind == "grouping")
        {
            var grouping = await db.Groupings.AsNoTracking().SingleOrDefaultAsync(x => x.Id == id, ct);
            return grouping is null ? null : new(kind, id, grouping.Published, grouping.Version, Capture(grouping));
        }
        if (kind == "grammar")
        {
            var grammar = await db.Grammars.AsNoTracking().SingleOrDefaultAsync(x => x.Id == id, ct);
            return grammar is null ? null : new(kind, id, grammar.Published, grammar.Version, Capture(grammar));
        }
        return null;
    }

    public async Task<Guid> Create(string kind, string payloadJson, CancellationToken ct = default, Guid? owner = null, string? dialect = null, bool fromMcp = false)
    {
        if (fromMcp && (owner is null || kind is not ("translation" or "choice")))
            throw new ArgumentException("Для черновика MCP нужен автор и поддерживаемый вид задания.");

        if (fromMcp && !await EfMcpEditorKeyRepository.ActiveEditors(db, DateTimeOffset.UtcNow).AnyAsync(x => x.Id == owner, ct))
            throw new InvalidOperationException("Для создания черновика нужна действующая роль редактора.");

        async Task<Guid> SaveNew(Guid id)
        {
            var code = ExerciseDialects.ForStorage(kind, dialect);
            if (owner.HasValue || code is not null)
                db.CourseMaterialAccesses.Add(new CourseMaterialAccess { Kind = kind, MaterialId = id, OwnerId = owner, Dialect = code, InCatalog = !owner.HasValue });
            await db.SaveChangesAsync(ct);
            return id;
        }

        if (kind == "word")
        {
            var p = Parse<WordMaterial>(payloadJson);
            var word = new WordEntry { Ossetian = p.Ossetian, Russian = p.Russian, Example = p.Example, ExampleRussian = p.ExampleRussian, AudioPath = p.AudioPath };
            db.Words.Add(word); return await SaveNew(word.Id);
        }
        if (kind is "audio" or "video" or "translation")
        {
            var p = Parse<ExerciseMaterial>(payloadJson);
            var exercise = new Exercise { Kind = kind, McpCreatorId = fromMcp ? owner : null,
                McpReviewNonce = fromMcp ? Guid.NewGuid() : null, RussianPrompt = p.RussianPrompt, OssetianAnswer = p.OssetianAnswer,
                TokensJson = JsonSerializer.Serialize(p.Tokens), AlternativesJson = JsonSerializer.Serialize(p.Alternatives),
                DistractorsJson = JsonSerializer.Serialize(p.Distractors ?? []),
                WordIdsJson = JsonSerializer.Serialize(p.WordIds), Explanation = p.Explanation, AudioPath = p.AudioPath,
                IllustrationsJson = JsonSerializer.Serialize(p.Illustrations, JsonOptions) };
            db.Exercises.Add(exercise); return await SaveNew(exercise.Id);
        }
        if (kind is ("listening" or "choice"))
        {
            var p = Parse<ListeningMaterial>(payloadJson);
            var exercise = new Exercise { Kind = kind, McpCreatorId = fromMcp ? owner : null,
                McpReviewNonce = fromMcp ? Guid.NewGuid() : null, RussianPrompt = p.Question, OptionsJson = JsonSerializer.Serialize(p.Options),
                CorrectOption = p.CorrectOption, AlternativesJson = JsonSerializer.Serialize(p.CorrectOptions ?? []), Transcript = p.Transcript, Explanation = p.Explanation, AudioPath = p.AudioPath,
                IllustrationsJson = JsonSerializer.Serialize(p.Illustrations, JsonOptions) };
            db.Exercises.Add(exercise); return await SaveNew(exercise.Id);
        }
        if (kind == "book")
        {
            var p = Parse<BookMaterial>(payloadJson);
            var book = new Book { Title = p.Title, Authors = p.Authors, Difficulty = p.Difficulty,
                Description = p.Description, CoverImagePath = p.CoverImagePath,
                CoverDesignJson = JsonSerializer.Serialize(p.CoverDesign ?? BookCoverDesign.ForTitle(p.Title), JsonOptions),
                LiteraryTranslation = p.TranslationReviewed ? p.LiteraryTranslation : "", DraftTranslation = p.TranslationReviewed ? "" : p.LiteraryTranslation,
                TranslationReviewed = p.TranslationReviewed, IllustrationsJson = JsonSerializer.Serialize(p.Illustrations ?? [], JsonOptions) };
            book.Chapters = p.Chapters.Select(x => new BookChapter { Id = x.Id == Guid.Empty ? Guid.NewGuid() : x.Id,
                Number = x.Number, Title = x.Title, TokensJson = JsonSerializer.Serialize(x.Tokens), Translation = x.Translation ?? "" }).ToList();
            db.Books.Add(book); await db.SaveChangesAsync(ct); return book.Id;
        }
        if (kind == "dialogue")
        {
            var p = Parse<DialogueMaterial>(payloadJson);
            var dialogue = new Dialogue { Title = p.Title, Dialect = p.Dialect, Level = p.Level, ScriptJson = payloadJson };
            db.Dialogues.Add(dialogue); return await SaveNew(dialogue.Id);
        }
        if (kind == "matching")
        {
            var p = Parse<MatchingMaterial>(payloadJson);
            var matching = new Matching { Title = p.Title, ScriptJson = payloadJson };
            db.Matchings.Add(matching); return await SaveNew(matching.Id);
        }
        if (kind == "picture")
        {
            var p = Parse<PictureMaterial>(payloadJson);
            var picture = new PictureMatching { Title = p.Title, ScriptJson = payloadJson };
            db.PictureMatchings.Add(picture); return await SaveNew(picture.Id);
        }
        if (kind == "grouping")
        {
            var p = Parse<GroupingMaterial>(payloadJson);
            var grouping = new Grouping { Title = p.Title, ScriptJson = payloadJson };
            db.Groupings.Add(grouping); return await SaveNew(grouping.Id);
        }
        if (kind == "grammar")
        {
            var p = Parse<GrammarMaterial>(payloadJson);
            var grammar = new Grammar { Title = p.Title, ScriptJson = payloadJson };
            db.Grammars.Add(grammar); return await SaveNew(grammar.Id);
        }
        throw new ArgumentException("Unknown material kind", nameof(kind));
    }

    public async Task<bool> UpdateDraft(string kind, Guid id, string payloadJson, CancellationToken ct = default, string? dialect = null)
    {
        if (kind == "word")
        {
            var word = await db.Words.SingleOrDefaultAsync(x => x.Id == id && !x.Published && x.PersonalOwnerId == null, ct);
            if (word is null) return false;
            Apply(word, Parse<WordMaterial>(payloadJson));
        }
        else if (kind is "audio" or "video" or "translation")
        {
            var exercise = await db.Exercises.SingleOrDefaultAsync(x => x.Id == id && x.Kind == kind && !x.Published, ct);
            if (exercise is null) return false;
            if (exercise.McpCreatorId.HasValue) exercise.McpReviewNonce = Guid.NewGuid();
            Apply(exercise, Parse<ExerciseMaterial>(payloadJson));
        }
        else if (kind is ("listening" or "choice"))
        {
            var exercise = await db.Exercises.SingleOrDefaultAsync(x => x.Id == id && x.Kind == kind && !x.Published, ct);
            if (exercise is null) return false;
            if (exercise.McpCreatorId.HasValue) exercise.McpReviewNonce = Guid.NewGuid();
            ApplyListening(exercise, Parse<ListeningMaterial>(payloadJson));
        }
        else if (kind == "book")
        {
            var book = await db.Books.Include(x => x.Chapters).SingleOrDefaultAsync(x => x.Id == id && !x.Published, ct);
            if (book is null) return false;
            Apply(book, Parse<BookMaterial>(payloadJson));
        }
        else if (kind == "dialogue")
        {
            var dialogue = await db.Dialogues.SingleOrDefaultAsync(x => x.Id == id && !x.Published, ct);
            if (dialogue is null) return false;
            Apply(dialogue, Parse<DialogueMaterial>(payloadJson));
        }
        else if (kind == "matching")
        {
            var matching = await db.Matchings.SingleOrDefaultAsync(x => x.Id == id && !x.Published, ct);
            if (matching is null) return false;
            Apply(matching, Parse<MatchingMaterial>(payloadJson));
        }
        else if (kind == "picture")
        {
            var picture = await db.PictureMatchings.SingleOrDefaultAsync(x => x.Id == id && !x.Published, ct);
            if (picture is null) return false;
            Apply(picture, Parse<PictureMaterial>(payloadJson));
        }
        else if (kind == "grouping")
        {
            var grouping = await db.Groupings.SingleOrDefaultAsync(x => x.Id == id && !x.Published, ct);
            if (grouping is null) return false;
            Apply(grouping, Parse<GroupingMaterial>(payloadJson));
        }
        else if (kind == "grammar")
        {
            var grammar = await db.Grammars.SingleOrDefaultAsync(x => x.Id == id && !x.Published, ct);
            if (grammar is null) return false;
            Apply(grammar, Parse<GrammarMaterial>(payloadJson));
        }
        else return false;
        // null means an older caller omitted the field; an explicit empty value clears it.
        if (dialect is not null) await SetDialect(kind, id, dialect, ct);
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateConcurrencyException) { return false; }
        return true;
    }

    private async Task SetDialect(string kind, Guid id, string? dialect, CancellationToken ct)
    {
        if (kind is "dialogue" or "book") return;
        var code = ExerciseDialects.ForStorage(kind, dialect);
        if (await db.CourseMaterialAccesses.FindAsync([kind, id], ct) is { } access)
            access.Dialect = code;
        else if (code is not null)
            // Legacy materials without an access row are already public on publication, but not shared for reuse.
            db.CourseMaterialAccesses.Add(new CourseMaterialAccess { Kind = kind, MaterialId = id, InCatalog = true, Dialect = code });
    }

    // A code generated for a different version or submitted by another editor cannot approve this text.
    private async Task<bool> CanApproveMcp(Exercise exercise, Guid? editorId, Guid? expected, Guid? submitted, CancellationToken ct)
    {
        if (exercise.McpCreatorId is not Guid creator) return true;
        return editorId == creator && expected is not null && submitted == expected &&
            await EfMcpEditorKeyRepository.ActiveEditors(db, DateTimeOffset.UtcNow).AnyAsync(x => x.Id == creator, ct) &&
            await db.CourseMaterialAccesses.AnyAsync(x => x.Kind == exercise.Kind && x.MaterialId == exercise.Id &&
                x.OwnerId == creator && !x.Blocked, ct);
    }

    public async Task<bool> PublishDraft(string kind, Guid id, Guid editorId, CancellationToken ct = default, Guid? mcpReviewNonce = null)
    {
        await using var tx = db.Database.CurrentTransaction is null ? await db.Database.BeginTransactionAsync(ct) : null;
        var material = await Material(kind, id, ct);
        if (material is null || material.Published) return false;
        if (kind == "word") (await db.Words.SingleAsync(x => x.Id == id, ct)).Published = true;
        else if (kind == "book")
        {
            var payload = Parse<BookMaterial>(material.PayloadJson);
            if (BookTranslationReview.HasWarnings(payload)) return false;
            payload = BookTranslationReview.Approve(payload);
            var book = await db.Books.Include(x => x.Chapters).SingleAsync(x => x.Id == id, ct);
            Apply(book, payload); book.Published = true;
            material = material with { PayloadJson = JsonSerializer.Serialize(payload, JsonOptions) };
        }
        else if (kind == "dialogue") (await db.Dialogues.SingleAsync(x => x.Id == id, ct)).Published = true;
        else if (kind == "matching") (await db.Matchings.SingleAsync(x => x.Id == id, ct)).Published = true;
        else if (kind == "picture") (await db.PictureMatchings.SingleAsync(x => x.Id == id, ct)).Published = true;
        else if (kind == "grammar") (await db.Grammars.SingleAsync(x => x.Id == id, ct)).Published = true;
        else if (kind == "grouping") (await db.Groupings.SingleAsync(x => x.Id == id, ct)).Published = true;
        else
        {
            var exercise = await db.Exercises.SingleAsync(x => x.Id == id && x.Kind == kind, ct);
            if (exercise.McpCreatorId.HasValue)
            {
                if (material.McpReviewNonce != exercise.McpReviewNonce ||
                    !await CanApproveMcp(exercise, editorId, exercise.McpReviewNonce, mcpReviewNonce, ct)) return false;
                exercise.McpReviewedAt = DateTimeOffset.UtcNow;
                exercise.McpReviewNonce = null;
            }
            exercise.Published = true;
        }
        string? dialect = null;
        if (EfCourseMaterialRepository.Supports(kind))
        {
            var access = await db.CourseMaterialAccesses.FindAsync([kind, id], ct);
            dialect = access?.Dialect;
            if (access?.OwnerId == editorId)
            {
                access.InCatalog = true;
                access.Shared = true;
            }
        }
        db.ContentRevisions.Add(new ContentRevision { Kind = kind, ContentId = id, Version = 1, BaseVersion = 0, Dialect = dialect,
            PayloadJson = material.PayloadJson, Published = true, EditorId = editorId, PublishedAt = DateTimeOffset.UtcNow });
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateConcurrencyException) { return false; }
        if (tx is not null) await tx.CommitAsync(ct);
        return true;
    }

    internal static void AddCoursePhrase(AdamDbContext db, Guid owner, Guid id, ExerciseMaterial phrase)
    {
        var exercise = new Exercise { Id = id, Kind = "translation", Published = true };
        Apply(exercise, phrase);
        db.Exercises.Add(exercise);
        db.CourseMaterialAccesses.Add(new CourseMaterialAccess { Kind = exercise.Kind, MaterialId = id,
            OwnerId = owner, InCatalog = false, Shared = false });
        db.ContentRevisions.Add(new ContentRevision { Kind = exercise.Kind, ContentId = id, Version = 1, BaseVersion = 0,
            PayloadJson = Capture(exercise), Published = true, EditorId = owner, PublishedAt = DateTimeOffset.UtcNow });
    }

    public Task<ContentRevision?> Revision(Guid id, CancellationToken ct = default) =>
        db.ContentRevisions.AsNoTracking().SingleOrDefaultAsync(x => x.Id == id, ct);

    public Task<List<ContentRevision>> History(string kind, Guid id, CancellationToken ct = default) =>
        db.ContentRevisions.AsNoTracking().Where(x => x.Kind == kind && x.ContentId == id && x.Published)
            .OrderByDescending(x => x.Version).ToListAsync(ct);

    public async Task<Guid?> StartRevision(string kind, Guid id, Guid editorId, CancellationToken ct = default)
    {
        var material = await Material(kind, id, ct);
        if (material is null || !material.Published || material.McpCreatorId is Guid creator && creator != editorId) return null;
        var existing = await db.ContentRevisions.AsNoTracking().SingleOrDefaultAsync(x => x.Kind == kind && x.ContentId == id && !x.Published, ct);
        if (existing is not null) return existing.Id;
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var dialect = await db.CourseMaterialAccesses.Where(a => a.Kind == kind && a.MaterialId == id)
            .Select(a => a.Dialect).SingleOrDefaultAsync(ct);
        if (!await db.ContentRevisions.AnyAsync(x => x.Kind == kind && x.ContentId == id && x.Published && x.Version == material.Version, ct))
            db.ContentRevisions.Add(new ContentRevision { Kind = kind, ContentId = id, Version = material.Version, BaseVersion = Math.Max(0, material.Version - 1), Dialect = dialect,
                PayloadJson = material.PayloadJson, Published = true, EditorId = editorId });
        var revision = new ContentRevision { Kind = kind, ContentId = id, Version = material.Version + 1, BaseVersion = material.Version, Dialect = dialect,
            PayloadJson = material.PayloadJson, EditorId = editorId, McpReviewNonce = material.McpCreatorId.HasValue ? Guid.NewGuid() : null };
        db.ContentRevisions.Add(revision);
        await db.SaveChangesAsync(ct); await tx.CommitAsync(ct);
        return revision.Id;
    }

    public async Task<bool> UpdateRevision(Guid id, string payloadJson, CancellationToken ct = default, string? dialect = null)
    {
        var revision = await db.ContentRevisions.SingleOrDefaultAsync(x => x.Id == id && !x.Published, ct);
        if (revision is null) return false;
        revision.PayloadJson = payloadJson;
        if (dialect is not null) revision.Dialect = ExerciseDialects.ForStorage(revision.Kind, dialect);
        if (revision.McpReviewNonce.HasValue) revision.McpReviewNonce = Guid.NewGuid();
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateConcurrencyException) { return false; }
        return true;
    }

    public async Task<bool> PublishRevision(Guid id, CancellationToken ct = default, Guid? editorId = null, Guid? mcpReviewNonce = null)
    {
        await using var tx = db.Database.CurrentTransaction is null ? await db.Database.BeginTransactionAsync(ct) : null;
        var revision = await db.ContentRevisions.SingleOrDefaultAsync(x => x.Id == id && !x.Published, ct);
        if (revision is null) return false;
        if (revision.Kind == "word")
        {
            var word = await db.Words.SingleOrDefaultAsync(x => x.Id == revision.ContentId && x.Published && x.Version == revision.BaseVersion, ct);
            if (word is null) return false;
            Apply(word, Parse<WordMaterial>(revision.PayloadJson)); word.Version++;
        }
        else if (revision.Kind is "audio" or "video" or "translation" or "listening" or "choice")
        {
            var exercise = await db.Exercises.SingleOrDefaultAsync(x => x.Id == revision.ContentId && x.Kind == revision.Kind && x.Published && x.Version == revision.BaseVersion, ct);
            if (exercise is null || !await CanApproveMcp(exercise, editorId, revision.McpReviewNonce, mcpReviewNonce, ct)) return false;
            if (exercise.McpCreatorId.HasValue)
            {
                if (revision.EditorId != editorId) return false;
                exercise.McpReviewedAt = DateTimeOffset.UtcNow;
                revision.McpReviewNonce = null;
            }
            if (revision.Kind is "audio" or "video" or "translation")
                // Поле «Другие допустимые ответы» убрано: в старых черновиках ревизий альтернативы ещё лежат в payload.
                Apply(exercise, Parse<ExerciseMaterial>(revision.PayloadJson) with { Alternatives = [] });
            else
                ApplyListening(exercise, Parse<ListeningMaterial>(revision.PayloadJson));
            exercise.Version++;
        }
        else if (revision.Kind == "book")
        {
            var book = await db.Books.Include(x => x.Chapters).SingleOrDefaultAsync(x => x.Id == revision.ContentId && x.Published && x.Version == revision.BaseVersion, ct);
            if (book is null) return false;
            var payload = Parse<BookMaterial>(revision.PayloadJson);
            if (BookTranslationReview.HasWarnings(payload)) return false;
            payload = BookTranslationReview.Approve(payload);
            revision.PayloadJson = JsonSerializer.Serialize(payload, JsonOptions);
            Apply(book, payload); book.Version++;
            var first = payload.Chapters.OrderBy(x => x.Number).First();
            var chapters = book.Chapters.ToDictionary(x => x.Id);
            var positions = await db.ReadingPositions.Where(x => x.BookId == book.Id).ToListAsync(ct);
            foreach (var position in positions)
            {
                var chapter = chapters.GetValueOrDefault(position.ChapterId);
                if (chapter is null) { position.ChapterId = first.Id; position.TokenIndex = 0; }
                else position.TokenIndex = Math.Min(position.TokenIndex, Math.Max(0, Parse<MaterialToken[]>(chapter.TokensJson).Length - 1));
            }
        }
        else if (revision.Kind == "dialogue")
        {
            var dialogue = await db.Dialogues.SingleOrDefaultAsync(x => x.Id == revision.ContentId && x.Published && x.Version == revision.BaseVersion, ct);
            if (dialogue is null) return false;
            Apply(dialogue, Parse<DialogueMaterial>(revision.PayloadJson)); dialogue.Version++;
        }
        else if (revision.Kind == "matching")
        {
            var matching = await db.Matchings.SingleOrDefaultAsync(x => x.Id == revision.ContentId && x.Published && x.Version == revision.BaseVersion, ct);
            if (matching is null) return false;
            Apply(matching, Parse<MatchingMaterial>(revision.PayloadJson)); matching.Version++;
        }
        else if (revision.Kind == "picture")
        {
            var picture = await db.PictureMatchings.SingleOrDefaultAsync(x => x.Id == revision.ContentId && x.Published && x.Version == revision.BaseVersion, ct);
            if (picture is null) return false;
            Apply(picture, Parse<PictureMaterial>(revision.PayloadJson)); picture.Version++;
        }
        else if (revision.Kind == "grouping")
        {
            var grouping = await db.Groupings.SingleOrDefaultAsync(x => x.Id == revision.ContentId && x.Published && x.Version == revision.BaseVersion, ct);
            if (grouping is null) return false;
            Apply(grouping, Parse<GroupingMaterial>(revision.PayloadJson)); grouping.Version++;
        }
        else if (revision.Kind == "grammar")
        {
            var grammar = await db.Grammars.SingleOrDefaultAsync(x => x.Id == revision.ContentId && x.Published && x.Version == revision.BaseVersion, ct);
            if (grammar is null) return false;
            Apply(grammar, Parse<GrammarMaterial>(revision.PayloadJson)); grammar.Version++;
        }
        else return false;
        await SetDialect(revision.Kind, revision.ContentId, revision.Dialect, ct);
        revision.Published = true; revision.PublishedAt = DateTimeOffset.UtcNow;
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateConcurrencyException) { return false; }
        if (tx is not null) await tx.CommitAsync(ct);
        return true;
    }

    public async Task<bool> DeleteDraft(string kind, Guid id, CancellationToken ct = default)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        if (kind == "word")
        {
            var word = await db.Words.SingleOrDefaultAsync(x => x.Id == id && !x.Published && x.DictionarySenseId == null && x.PersonalOwnerId == null, ct);
            if (word is null) return false;
            db.Words.Remove(word);
        }
        else if (kind is "audio" or "video" or "translation" or "listening" or "choice")
        {
            var exercise = await db.Exercises.SingleOrDefaultAsync(x => x.Id == id && x.Kind == kind && !x.Published, ct);
            if (exercise is null) return false;
            db.Exercises.Remove(exercise);
        }
        else if (kind == "book")
        {
            var book = await db.Books.Include(x => x.Chapters).SingleOrDefaultAsync(x => x.Id == id && !x.Published, ct);
            if (book is null) return false;
            db.Books.Remove(book);
        }
        else if (kind == "dialogue")
        {
            var dialogue = await db.Dialogues.SingleOrDefaultAsync(x => x.Id == id && !x.Published, ct);
            if (dialogue is null) return false;
            db.Dialogues.Remove(dialogue);
        }
        else if (kind == "matching")
        {
            var matching = await db.Matchings.SingleOrDefaultAsync(x => x.Id == id && !x.Published, ct);
            if (matching is null) return false;
            db.Matchings.Remove(matching);
        }
        else if (kind == "picture")
        {
            var picture = await db.PictureMatchings.SingleOrDefaultAsync(x => x.Id == id && !x.Published, ct);
            if (picture is null) return false;
            db.PictureMatchings.Remove(picture);
        }
        else if (kind == "grouping")
        {
            var grouping = await db.Groupings.SingleOrDefaultAsync(x => x.Id == id && !x.Published, ct);
            if (grouping is null) return false;
            db.Groupings.Remove(grouping);
        }
        else if (kind == "grammar")
        {
            var grammar = await db.Grammars.SingleOrDefaultAsync(x => x.Id == id && !x.Published, ct);
            if (grammar is null) return false;
            db.Grammars.Remove(grammar);
        }
        else return false;
        await db.ContentRevisions.Where(x => x.Kind == kind && x.ContentId == id && !x.Published).ExecuteDeleteAsync(ct);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return true;
    }

    public async Task<ArchiveDeletionResult> DeleteArchived(string kind, Guid id, Guid editorId, bool isAdmin, CancellationToken ct = default)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await EfCurriculumRepository.LockMaterials(db, ct);
        await EfCourseMaterialRepository.LockAccess(db, kind, id, ct);
        var owner = await db.CourseMaterialAccesses.Where(x => x.Kind == kind && x.MaterialId == id)
            .Select(x => x.OwnerId).SingleOrDefaultAsync(ct);
        if (owner.HasValue ? owner != editorId : EfCourseMaterialRepository.Supports(kind) && !isAdmin)
            return ArchiveDeletionResult.Forbidden;

        if (kind == "word")
        {
            await db.Database.ExecuteSqlInterpolatedAsync($"SELECT 1 FROM \"Words\" WHERE \"Id\" = {id} FOR UPDATE", ct);
        }
        if (await HasMaterialReferences(kind, id, ct)) return ArchiveDeletionResult.InUse;

        var deleted = kind switch
        {
            "word" => await db.Words.Where(x => x.Id == id && x.Published && x.Archived && x.DictionarySenseId == null).ExecuteDeleteAsync(ct),
            "book" => await db.Books.Where(x => x.Id == id && x.Published && x.Archived).ExecuteDeleteAsync(ct),
            "audio" or "video" or "translation" or "listening" or "choice" => await db.Exercises.Where(x =>
                x.Id == id && x.Kind == kind && x.Published && x.Archived).ExecuteDeleteAsync(ct),
            "dialogue" => await db.Dialogues.Where(x => x.Id == id && x.Published && x.Archived).ExecuteDeleteAsync(ct),
            "matching" => await db.Matchings.Where(x => x.Id == id && x.Published && x.Archived).ExecuteDeleteAsync(ct),
            "picture" => await db.PictureMatchings.Where(x => x.Id == id && x.Published && x.Archived).ExecuteDeleteAsync(ct),
            "grammar" => await db.Grammars.Where(x => x.Id == id && x.Published && x.Archived).ExecuteDeleteAsync(ct),
            "grouping" => await db.Groupings.Where(x => x.Id == id && x.Published && x.Archived).ExecuteDeleteAsync(ct),
            _ => 0
        };
        if (deleted != 1) return ArchiveDeletionResult.Unavailable;
        await db.CourseMaterialAccesses.Where(x => x.Kind == kind && x.MaterialId == id).ExecuteDeleteAsync(ct);
        await db.ContentRevisions.Where(x => x.Kind == kind && x.ContentId == id).ExecuteDeleteAsync(ct);
        await tx.CommitAsync(ct);
        return ArchiveDeletionResult.Deleted;
    }

    private async Task<bool> HasMaterialReferences(string kind, Guid id, CancellationToken ct)
    {
        var hasStoredProgress = kind switch
        {
            "audio" or "video" or "translation" or "listening" or "choice" =>
                await db.Attempts.AnyAsync(x => x.ExerciseId == id, ct)
                || await db.ExerciseRewards.AnyAsync(x => x.ExerciseId == id, ct),
            "dialogue" => await db.DialogueSessions.AnyAsync(x => x.DialogueId == id, ct)
                || await db.DialogueRewards.AnyAsync(x => x.DialogueId == id, ct),
            "book" => await db.ReadingPositions.AnyAsync(x => x.BookId == id, ct),
            "word" => await db.SavedWords.AnyAsync(x => x.WordId == id, ct)
                || await db.WordReviewStates.AnyAsync(x => x.WordId == id, ct)
                || await db.WordReviewRewards.AnyAsync(x => x.WordId == id, ct)
                || await db.WordReviewMasteries.AnyAsync(x => x.WordId == id, ct),
            _ => false
        };
        if (hasStoredProgress) return true;

        var snapshots = db.Courses.Select(x => x.DraftJson)
            .Concat(db.CourseVersions.Select(x => x.SnapshotJson))
            .Concat(db.LibraryLessons.Select(x => x.LessonJson))
            .Concat(db.LessonRuns.Select(x => x.SnapshotJson))
            .Concat(db.CoursePracticeRuns.Select(x => x.StateJson))
            .Concat(db.ContentRevisions.Where(x => x.Kind != kind || x.ContentId != id).Select(x => x.PayloadJson));
        if (kind == "word")
        {
            snapshots = snapshots.Concat(db.Chapters.Select(x => x.TokensJson))
                .Concat(db.Exercises.Select(x => x.WordIdsJson))
                .Concat(db.Attempts.Select(x => x.WordIdsJson))
                .Concat(db.Dialogues.Select(x => x.ScriptJson))
                .Concat(db.DialogueSessions.Select(x => x.ScriptJson))
                .Concat(db.Matchings.Select(x => x.ScriptJson))
                .Concat(db.PictureMatchings.Select(x => x.ScriptJson))
                .Concat(db.Grammars.Select(x => x.ScriptJson))
                .Concat(db.Groupings.Select(x => x.ScriptJson))
                .Concat(db.WordReviewSessions.Select(x => x.ItemsJson));
        }

        var referenceProperty = kind switch
        {
            "audio" or "video" or "translation" or "listening" or "choice" => "exerciseId",
            "dialogue" => "dialogueId",
            "book" => "bookId",
            "word" => "wordId",
            _ => "materialId"
        };
        var key = id.ToString("D");
        await foreach (var snapshot in snapshots.Where(json => json.ToLower().Contains(key)).AsAsyncEnumerable().WithCancellation(ct))
        {
            try
            {
                using var document = JsonDocument.Parse(snapshot);
                var root = document.RootElement;
                if (ContainsMaterialId(root, referenceProperty, id)
                    || (kind == "word" && ContainsWordIds(root, id)))
                    return true;
            }
            catch (JsonException)
            {
                // A damaged snapshot with the matching ID may still depend on the material.
                return true;
            }
        }
        return false;
    }

    private static bool ContainsMaterialId(JsonElement element, string referenceProperty, Guid id)
    {
        if (element.ValueKind == JsonValueKind.Array)
            return element.EnumerateArray().Any(item => ContainsMaterialId(item, referenceProperty, id));

        if (element.ValueKind != JsonValueKind.Object) return false;

        foreach (var property in element.EnumerateObject())
        {
            if ((property.Name.Equals("materialId", StringComparison.OrdinalIgnoreCase)
                || property.Name.Equals(referenceProperty, StringComparison.OrdinalIgnoreCase)) && IsId(property.Value, id))
                return true;
            if (referenceProperty == "wordId")
            {
                if (property.Name.Equals("wordIds", StringComparison.OrdinalIgnoreCase) && ContainsWordIds(property.Value, id))
                    return true;

                if (property.Value.ValueKind == JsonValueKind.String &&
                    (property.Name.Equals("wordIdsJson", StringComparison.OrdinalIgnoreCase)
                        || property.Name.Equals("payloadJson", StringComparison.OrdinalIgnoreCase)) &&
                    property.Value.GetString() is { } json && json.Contains(id.ToString("D"), StringComparison.OrdinalIgnoreCase))
                {
                    using var embedded = JsonDocument.Parse(json);
                    if (ContainsWordIds(embedded.RootElement, id) || ContainsMaterialId(embedded.RootElement, referenceProperty, id))
                        return true;
                }
            }
            if (ContainsMaterialId(property.Value, referenceProperty, id)) return true;
        }
        return false;
    }

    private static bool ContainsWordIds(JsonElement value, Guid id) =>
        value.ValueKind == JsonValueKind.Array && value.EnumerateArray().Any(item => IsId(item, id));

    private static bool IsId(JsonElement value, Guid id) =>
        value.ValueKind == JsonValueKind.String && value.TryGetGuid(out var parsed) && parsed == id;

    public async Task<bool> DeleteRevision(Guid id, CancellationToken ct = default)
    {
        var revision = await db.ContentRevisions.SingleOrDefaultAsync(x => x.Id == id && !x.Published, ct);
        if (revision is null) return false;
        db.ContentRevisions.Remove(revision);
        await db.SaveChangesAsync(ct);
        return true;
    }

    public async Task<bool> SetArchived(string kind, Guid id, bool archived, CancellationToken ct = default)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        if (archived)
        {
            await EfCurriculumRepository.LockMaterials(db, ct);
            if ((await new EfCurriculumRepository(db).MaterialUsage(kind, id, ct)).Count > 0) return false;
        }
        var changed = await UpdateArchived(kind, id, archived, ct);
        await tx.CommitAsync(ct);
        return changed;
    }

    private async Task<bool> UpdateArchived(string kind, Guid id, bool archived, CancellationToken ct)
    {
        if (kind == "word")
            return await db.Words.Where(x => x.Id == id && x.Published && x.DictionarySenseId == null && x.Archived != archived)
                .ExecuteUpdateAsync(x => x.SetProperty(p => p.Archived, archived), ct) == 1;
        if (kind is "audio" or "video" or "translation" or "listening" or "choice")
            return await db.Exercises.Where(x => x.Id == id && x.Kind == kind && x.Published && x.Archived != archived)
                .ExecuteUpdateAsync(x => x.SetProperty(p => p.Archived, archived), ct) == 1;
        if (kind == "book")
            return await db.Books.Where(x => x.Id == id && x.Published && x.Archived != archived)
                .ExecuteUpdateAsync(x => x.SetProperty(p => p.Archived, archived), ct) == 1;
        if (kind == "dialogue")
            return await db.Dialogues.Where(x => x.Id == id && x.Published && x.Archived != archived)
                .ExecuteUpdateAsync(x => x.SetProperty(p => p.Archived, archived), ct) == 1;
        if (kind == "matching")
            return await db.Matchings.Where(x => x.Id == id && x.Published && x.Archived != archived)
                .ExecuteUpdateAsync(x => x.SetProperty(p => p.Archived, archived), ct) == 1;
        if (kind == "picture")
            return await db.PictureMatchings.Where(x => x.Id == id && x.Published && x.Archived != archived)
                .ExecuteUpdateAsync(x => x.SetProperty(p => p.Archived, archived), ct) == 1;
        if (kind == "grouping")
            return await db.Groupings.Where(x => x.Id == id && x.Published && x.Archived != archived)
                .ExecuteUpdateAsync(x => x.SetProperty(p => p.Archived, archived), ct) == 1;
        if (kind == "grammar")
            return await db.Grammars.Where(x => x.Id == id && x.Published && x.Archived != archived)
                .ExecuteUpdateAsync(x => x.SetProperty(p => p.Archived, archived), ct) == 1;
        return false;
    }

    private static T Parse<T>(string json) => JsonSerializer.Deserialize<T>(json, JsonOptions) ?? throw new ArgumentException("Invalid material payload");
    private static string Capture(WordEntry x) => JsonSerializer.Serialize(new WordMaterial(x.Ossetian, x.Russian, x.Example, x.AudioPath, x.ExampleRussian), JsonOptions);
    private static string Capture(Exercise x) => x.Kind is ("listening" or "choice")
        ? JsonSerializer.Serialize(new ListeningMaterial(x.RussianPrompt, Parse<string[]>(x.OptionsJson), x.CorrectOption,
            x.Transcript, x.Explanation, x.AudioPath, x.Kind == "choice" ? Parse<int[]>(x.AlternativesJson) : null) { Illustrations = Parse<IllustrationMedia[]>(x.IllustrationsJson) }, JsonOptions)
        : JsonSerializer.Serialize(new ExerciseMaterial(x.Kind, x.RussianPrompt, x.OssetianAnswer,
            Parse<string[]>(x.TokensJson), Parse<string[]>(x.AlternativesJson), x.Explanation, Parse<Guid[]>(x.WordIdsJson), x.AudioPath,
            Parse<string[][]>(x.DistractorsJson)) { Illustrations = Parse<IllustrationMedia[]>(x.IllustrationsJson) }, JsonOptions);
    private static string Capture(Book x) => JsonSerializer.Serialize(new BookMaterial(x.Title, x.Description, x.Chapters.OrderBy(c => c.Number)
        .Select(c => new MaterialChapter(c.Id, c.Number, c.Title, Parse<MaterialToken[]>(c.TokensJson), c.Translation)).ToArray(),
        x.TranslationReviewed ? x.LiteraryTranslation : x.DraftTranslation, x.Authors, x.Difficulty, x.CoverImagePath,
        Parse<ReadingIllustration[]>(x.IllustrationsJson), x.TranslationReviewed,
        BookCoverDesign.Read(x.CoverDesignJson, x.Title)), JsonOptions);
    private static void Apply(WordEntry x, WordMaterial p) { x.Ossetian = p.Ossetian; x.Russian = p.Russian; x.Example = p.Example; x.ExampleRussian = p.ExampleRussian; x.AudioPath = p.AudioPath; }
    private static void Apply(Exercise x, ExerciseMaterial p)
    {
        x.RussianPrompt = p.RussianPrompt; x.OssetianAnswer = p.OssetianAnswer; x.Explanation = p.Explanation; x.AudioPath = p.AudioPath;
        x.IllustrationsJson = JsonSerializer.Serialize(p.Illustrations, JsonOptions);
        x.TokensJson = JsonSerializer.Serialize(p.Tokens); x.AlternativesJson = JsonSerializer.Serialize(p.Alternatives); x.WordIdsJson = JsonSerializer.Serialize(p.WordIds);
        x.DistractorsJson = JsonSerializer.Serialize(p.Distractors ?? []);
    }
    private static void ApplyListening(Exercise x, ListeningMaterial p)
    {
        x.RussianPrompt = p.Question; x.OptionsJson = JsonSerializer.Serialize(p.Options); x.CorrectOption = p.CorrectOption;
        if (x.Kind == "choice") x.AlternativesJson = JsonSerializer.Serialize(p.CorrectOptions ?? []);
        x.Transcript = p.Transcript; x.Explanation = p.Explanation; x.AudioPath = p.AudioPath;
        x.IllustrationsJson = JsonSerializer.Serialize(p.Illustrations, JsonOptions);
    }
    private static string Capture(Dialogue x)
    {
        var p = Parse<DialogueMaterial>(x.ScriptJson);
        return JsonSerializer.Serialize(p with { Title = x.Title, Dialect = x.Dialect, Level = x.Level }, JsonOptions);
    }
    private void Apply(Dialogue x, DialogueMaterial p)
    {
        x.Title = p.Title; x.Dialect = p.Dialect; x.Level = p.Level;
        x.ScriptJson = JsonSerializer.Serialize(p, JsonOptions);
    }
    private static string Capture(Matching x)
    {
        var p = Parse<MatchingMaterial>(x.ScriptJson);
        return JsonSerializer.Serialize(p with { Title = x.Title }, JsonOptions);
    }
    private void Apply(Matching x, MatchingMaterial p)
    {
        x.Title = p.Title;
        x.ScriptJson = JsonSerializer.Serialize(p, JsonOptions);
    }
    private static string Capture(PictureMatching x)
    {
        var p = Parse<PictureMaterial>(x.ScriptJson);
        return JsonSerializer.Serialize(p with { Title = x.Title }, JsonOptions);
    }
    private void Apply(PictureMatching x, PictureMaterial p)
    {
        x.Title = p.Title;
        x.ScriptJson = JsonSerializer.Serialize(p, JsonOptions);
    }
    private static string Capture(Grouping x)
    {
        var p = Parse<GroupingMaterial>(x.ScriptJson);
        return JsonSerializer.Serialize(p with { Title = x.Title }, JsonOptions);
    }
    private void Apply(Grouping x, GroupingMaterial p)
    {
        x.Title = p.Title;
        x.ScriptJson = JsonSerializer.Serialize(p, JsonOptions);
    }
    private static string Capture(Grammar x)
    {
        var p = Parse<GrammarMaterial>(x.ScriptJson);
        return JsonSerializer.Serialize(p with { Title = x.Title }, JsonOptions);
    }
    private void Apply(Grammar x, GrammarMaterial p)
    {
        x.Title = p.Title;
        x.ScriptJson = JsonSerializer.Serialize(p, JsonOptions);
    }
    private void Apply(Book x, BookMaterial p)
    {
        x.Title = p.Title; x.Authors = p.Authors; x.Difficulty = p.Difficulty;
        x.Description = p.Description; x.CoverImagePath = p.CoverImagePath;
        x.CoverDesignJson = JsonSerializer.Serialize(p.CoverDesign ?? BookCoverDesign.ForTitle(p.Title), JsonOptions);
        x.LiteraryTranslation = p.TranslationReviewed ? p.LiteraryTranslation : "";
        x.DraftTranslation = p.TranslationReviewed ? "" : p.LiteraryTranslation;
        x.TranslationReviewed = p.TranslationReviewed;
        x.IllustrationsJson = JsonSerializer.Serialize(p.Illustrations ?? [], JsonOptions);
        var wanted = p.Chapters.Select(c => c.Id).ToHashSet();
        foreach (var old in x.Chapters.Where(c => !wanted.Contains(c.Id)).ToList()) { db.Chapters.Remove(old); x.Chapters.Remove(old); }
        foreach (var chapter in p.Chapters)
        {
            var current = x.Chapters.SingleOrDefault(c => c.Id == chapter.Id);
            if (current is null)
                x.Chapters.Add(new BookChapter { Id = chapter.Id, BookId = x.Id, Number = chapter.Number, Title = chapter.Title, TokensJson = JsonSerializer.Serialize(chapter.Tokens), Translation = chapter.Translation ?? "" });
            else { current.Number = chapter.Number; current.Title = chapter.Title; current.TokensJson = JsonSerializer.Serialize(chapter.Tokens); current.Translation = chapter.Translation ?? ""; }
        }
    }
}
