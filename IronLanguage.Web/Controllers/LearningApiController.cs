using System.Text.Json;
using IronLanguage.Db;
using IronLanguage.Web.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace IronLanguage.Web.Controllers;

public sealed record AnswerInput(int[] TokenIndices);
public sealed record ReadingInput(Guid ChapterId, int TokenIndex);
public sealed record OpenedBookInput(Guid ChapterId);
public sealed record ReviewInput(string Translation);
public sealed record BookToken(string Text, Guid? WordId, DictionaryMatch[]? Matches = null);

[ApiController, AutoValidateAntiforgeryToken, Route("api/v1")]
public sealed class LearningApiController(ICatalogRepository catalog, IProgressRepository progress, LearningService learning, DictionaryService dictionary, GuestLearningStore guests) : ControllerBase
{
    private static readonly JsonSerializerOptions BookJsonOptions = new(JsonSerializerDefaults.Web);
    [HttpGet("catalog")]
    public async Task<IActionResult> Catalog(CancellationToken ct)
    {
        var exercises = await catalog.Exercises(ct: ct);
        var credits = await catalog.ExerciseAttributions(exercises.Select(x => x.Id).ToArray(), ct);
        var books = await catalog.Books(ct);
        return Ok(new
        {
            exercises = exercises.Select(x =>
            {
                var credit = credits.GetValueOrDefault((x.Kind, x.Id));
                return new { x.Id, x.Kind, x.RussianPrompt, AudioPath = x.Kind == "video" ? null : x.AudioPath, credit.Author, credit.Dialect };
            }),
            books = books.Select(x => new { x.Id, x.Title, x.Authors, x.Difficulty, x.Description, x.CoverImagePath })
        });
    }

    [HttpGet("exercises/{id:guid}")]
    public async Task<IActionResult> Exercise(Guid id, CancellationToken ct)
    {
        var x = await catalog.Exercise(id, ct: ct);
        if (x is null) return NotFound();
        var credit = (await catalog.ExerciseAttributions([id], ct)).GetValueOrDefault((x.Kind, id));
        return Ok(new { x.Id, x.Kind, x.RussianPrompt, AudioPath = x.Kind == "video" ? null : x.AudioPath, credit.Dialect, tokens = LearningService.ParseTokens(x.TokensJson) });
    }

    [HttpPost("exercises/{id:guid}/attempts")]
    public async Task<IActionResult> Start(Guid id, CancellationToken ct)
    {
        try
        {
            if (User.UserId() is null)
            {
                var guest = await learning.StartGuest(guests.Owner(HttpContext), id, ct);
                return guest is null ? NotFound() : Ok(new { guest.Value.Card, attemptId = guest.Value.Attempt.Id, draftIndices = Array.Empty<int>() });
            }
            var result = await learning.Start(User.UserId(), id, ct);
            return result is null ? NotFound() : Ok(new { result.Value.Card, attemptId = result.Value.Attempt!.Id,
                draftIndices = JsonSerializer.Deserialize<int[]>(result.Value.Attempt.DraftIndicesJson) ?? [] });
        }
        catch (GuestCapacityException error) { return StatusCode(503, new { error = error.Message }); }
    }

    [Authorize, HttpGet("attempts/{id:guid}")]
    public async Task<IActionResult> Attempt(Guid id, CancellationToken ct)
    {
        var attempt = await progress.Attempt(User.UserId()!.Value, id, ct);
        return attempt is null || attempt.LessonRunId is not null ? NotFound() : Ok(new { attempt.Id, attempt.ExerciseId, attempt.StartedAt, attempt.CompletedAt, attempt.Correct, attempt.SubmittedAnswer });
    }

    [TrackAchievements(AchievementSource.Exercises | AchievementSource.Activity)]
    [HttpPost("attempts/{id:guid}/answer")]
    public async Task<IActionResult> Answer(Guid id, AnswerInput input, CancellationToken ct)
    {
        try
        {
            var answer = User.UserId() is Guid userId
                ? await learning.Answer(userId, id, input.TokenIndices ?? [], ct)
                : await learning.AnswerGuest(guests.Owner(HttpContext), id, input.TokenIndices ?? [], ct);
            return answer is null ? NotFound() : Ok(answer);
        }
        catch (ArgumentException error) { return BadRequest(new { error = error.Message }); }
    }

    [Authorize, HttpPut("attempts/{id:guid}/draft")]
    public async Task<IActionResult> SaveDraft(Guid id, AnswerInput input, CancellationToken ct)
    {
        try
        {
            var saved = await learning.SaveDraft(User.UserId()!.Value, id, input.TokenIndices ?? [], ct);
            return saved is null ? NotFound() : saved.Value ? NoContent() : Conflict();
        }
        catch (ArgumentException error) { return BadRequest(new { error = error.Message }); }
    }

    [HttpGet("words")]
    public async Task<IActionResult> Words(CancellationToken ct)
    {
        var words = await catalog.Words(ct);
        return Ok(words.GroupBy(x => VocabularyWords.Normalize(x.Ossetian) is { Length: > 0 } key ? key : "word:" + x.Id)
            .Select(group =>
            {
                var first = group.First();
                return new
                {
                    first.Id, Ossetian = group.Select(x => x.Ossetian).OrderBy(x => x.Length).First(),
                    Russian = VocabularyWords.Combine(group.Select(x => x.Russian)),
                    first.Example, first.AudioPath
                };
            }));
    }

    [Authorize, HttpGet("vocabulary/saved-ids")]
    public async Task<IActionResult> SavedVocabularyIds([FromServices] IWordReviewRepository review, CancellationToken ct)
    {
        var owner = User.UserId()!.Value;
        return Ok(new { words = await review.SavedWordIds(owner, ct), senses = await review.SavedSenseIds(owner, ct) });
    }

    [Authorize, HttpGet("vocabulary")]
    public async Task<IActionResult> Vocabulary(CancellationToken ct) => Ok((await progress.SavedWords(User.UserId()!.Value, ct)).Select(x =>
        new { x.WordId, x.Word.Ossetian, x.Word.Russian, x.Word.Example, x.Word.AudioPath, x.Word.DictionaryNote, x.Errors, x.ReviewedAt }));

    [TrackAchievements(AchievementSource.Words)]
    [Authorize, HttpPost("vocabulary/{id:guid}")]
    public async Task<IActionResult> SaveWord(Guid id, CancellationToken ct) => await progress.AddWord(User.UserId()!.Value, id, ct) ? Ok() : NotFound();

    [TrackAchievements(AchievementSource.Words)]
    [Authorize, HttpPost("vocabulary/dictionary/{id:guid}")]
    public async Task<IActionResult> SaveDictionaryWord(Guid id, CancellationToken ct)
    {
        var wordId = await dictionary.EnsureSavedWord(id, ct);
        return wordId is Guid value && await progress.AddWord(User.UserId()!.Value, value, ct) ? Ok() : NotFound();
    }

    [TrackAchievements(AchievementSource.Words)]
    [Authorize, HttpDelete("vocabulary/{id:guid}")]
    public async Task<IActionResult> RemoveWord(Guid id, CancellationToken ct) => await progress.RemoveWord(User.UserId()!.Value, id, ct) ? NoContent() : NotFound();

    [Authorize, HttpPost("vocabulary/{id:guid}/review")]
    public async Task<IActionResult> Review(Guid id, ReviewInput input, CancellationToken ct)
    {
        var word = await catalog.Word(id, ct);
        if (word is null) return NotFound();
        var translations = await catalog.WordTranslations(id, ct);
        var expected = VocabularyWords.Combine(translations.Length > 0 ? translations : [word.Russian]);
        var variants = translations.Length > 0 ? translations.Append(expected).ToArray() : [word.Russian];
        var correct = LearningService.IsWordAnswerCorrect(variants, word.DictionarySenseId is not null, input.Translation);
        return await progress.ReviewWord(User.UserId()!.Value, id, correct, ct) ? Ok(new { correct, expected }) : NotFound();
    }

    [HttpPost("words/{id:guid}/review")]
    public async Task<IActionResult> GuestReview(Guid id, ReviewInput input, CancellationToken ct)
    {
        var word = await catalog.Word(id, ct);
        if (word is null) return NotFound();
        var translations = await catalog.WordTranslations(id, ct);
        var expected = VocabularyWords.Combine(translations.Length > 0 ? translations : [word.Russian]);
        var variants = translations.Length > 0 ? translations.Append(expected).ToArray() : [word.Russian];
        return Ok(new
        {
            correct = LearningService.IsWordAnswerCorrect(variants, word.DictionarySenseId is not null, input.Translation),
            expected
        });
    }

    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    [HttpGet("books")]
    public async Task<IActionResult> Books([FromServices] IReadingLibraryRepository library, CancellationToken ct)
    {
        var books = await library.Shelf(User.UserId(), ct);
        return Ok(books.Select(x =>
        {
            var design = BookCoverDesign.Read(x.CoverDesignJson, x.Title);
            return new
            {
                x.Id, x.Title, x.Authors, x.Difficulty, x.Description, x.CoverImagePath,
                coverDesign = design, x.ChapterIds, x.TranslationCount, x.Recent,
                artwork = design == BookCoverDesign.ForTitle(x.Title) ? ShelfArtwork(x) : null
            };
        }));
    }

    private static string? ShelfArtwork(ReadingShelfBook book)
    {
        try
        {
            var artwork = JsonSerializer.Deserialize<ReadingIllustration[]>(book.IllustrationsJson, BookJsonOptions);
            return artwork?.FirstOrDefault(i => i is not null && book.ChapterIds.Contains(i.ChapterId)
                && ReadingContent.ValidImagePath(i.ImagePath))?.ImagePath;
        }
        catch (JsonException) { return null; }
    }

    [Authorize, HttpPost("books/{id:guid}/opened")]
    public async Task<IActionResult> Opened(Guid id, OpenedBookInput input,
        [FromServices] IReadingLibraryRepository library, CancellationToken ct) =>
        await library.Opened(User.UserId()!.Value, id, input.ChapterId, ct) ? NoContent() : NotFound();

    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    [HttpGet("books/{id:guid}")]
    public async Task<IActionResult> Book(Guid id, CancellationToken ct)
    {
        var book = await catalog.Book(id, ct);
        if (book is null) return NotFound();
        var canReadTranslation = book.TranslationReviewed || User.IsInRole("Editor");
        var legacyTranslation = book.TranslationReviewed ? book.LiteraryTranslation : book.DraftTranslation;
        var chapters = book.Chapters.OrderBy(x => x.Number).Select(x => new
            { x.Id, x.Number, x.Title, tokens = JsonSerializer.Deserialize<BookToken[]>(x.TokensJson, BookJsonOptions) ?? [],
                translation = canReadTranslation ? (string.IsNullOrEmpty(x.Translation) && book.Chapters.Count == 1 ? legacyTranslation : x.Translation) : "" }).ToArray();
        var senseIds = chapters.SelectMany(x => x.tokens).SelectMany(x => x.Matches ?? []).Select(x => x.SenseId).Distinct().ToArray();
        var meanings = await dictionary.Meanings(senseIds, ct);
        return Ok(new { book.Id, book.Title, book.Authors, book.Difficulty, book.Description, book.CoverImagePath,
            coverDesign = BookCoverDesign.Read(book.CoverDesignJson, book.Title),
            literaryTranslation = book.TranslationReviewed ? book.LiteraryTranslation : User.IsInRole("Editor") ? book.DraftTranslation : "",
            book.TranslationReviewed, illustrations = JsonSerializer.Deserialize<ReadingIllustration[]>(book.IllustrationsJson, BookJsonOptions) ?? [],
            chapters, dictionary = meanings });
    }

    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    [Authorize, HttpGet("books/{id:guid}/position")]
    public async Task<IActionResult> Position(Guid id, CancellationToken ct)
    {
        var book = await catalog.Book(id, ct);
        if (book is null) return NotFound();
        return Ok(await progress.ReadingPosition(User.UserId()!.Value, id, ct));
    }

    [TrackAchievements(AchievementSource.Reading)]
    [Authorize, HttpPut("books/{id:guid}/position")]
    public async Task<IActionResult> SavePosition(Guid id, ReadingInput input, CancellationToken ct)
    {
        var book = await catalog.Book(id, ct);
        if (book is null) return NotFound();
        var chapter = book.Chapters.SingleOrDefault(x => x.Id == input.ChapterId);
        if (chapter is null || input.TokenIndex < 0 || input.TokenIndex >= (JsonSerializer.Deserialize<BookToken[]>(chapter.TokensJson, BookJsonOptions)?.Length ?? 0)) return BadRequest();
        await progress.SaveReadingPosition(User.UserId()!.Value, id, chapter.Id, input.TokenIndex, ct);
        return NoContent();
    }

    [Authorize, HttpGet("progress")]
    public async Task<IActionResult> Progress(CancellationToken ct)
    {
        var userId = User.UserId()!.Value;
        return Ok(LearningService.Summarize(await progress.Activities(userId, ct), await progress.Achievements(userId, ct)));
    }
}
