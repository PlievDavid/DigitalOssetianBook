using System.Text.Json;
using IronLanguage.Web.Models;
using IronLanguage.Web.Controllers;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using IronLanguage.Db;
using IronLanguage.Web.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.Http;
using System.Security.Claims;

var path = Path.Combine(Directory.GetCurrentDirectory(), "IronLanguage.Web", "Data", "reading", "drafts.json");
var drafts = ReadingDraftCatalog.Read(path);
var publishedSeeds = ReadingPublicationSeeds.Read(Path.GetDirectoryName(path)!);
var checks = 0;
void Check(bool condition, string message)
{
    checks++;
    if (!condition) throw new InvalidOperationException(message);
}

Check(drafts.Length == 8, "Ожидались восемь произведений.");
Check(ReadingArtwork.LegacyPaths.Count == 16, "Не все прежние адреса рисунков сохранены.");
foreach (var (legacyPath, webpPath) in ReadingArtwork.LegacyPaths)
{
    Check(legacyPath.EndsWith(".png", StringComparison.Ordinal) && webpPath.EndsWith(".webp", StringComparison.Ordinal),
        "Неверное перенаправление старой иллюстрации.");
    var imageBytes = File.ReadAllBytes(Path.Combine("IronLanguage.Web", "wwwroot", webpPath.TrimStart('/')));
    Check(imageBytes.Length > 12 && System.Text.Encoding.ASCII.GetString(imageBytes, 0, 4) == "RIFF"
        && System.Text.Encoding.ASCII.GetString(imageBytes, 8, 4) == "WEBP", "Подготовленный рисунок не является WebP.");
}
Check(ReadingContent.ValidImagePath("/images/reading/schoolboy-interior-v1.webp"), "WebP рисунка не прошёл проверку.");
Check(ReadingContent.ValidImagePath("/images/reading/schoolboy-interior-v1.png"), "Старый путь рисунка должен оставаться допустимым.");
Check(!ReadingContent.ValidImagePath("/images/reading/schoolboy-interior-v1.webp?x=1"), "Принят query в пути WebP.");
if (args.Contains("--http"))
{
    using var handler = new HttpClientHandler { AllowAutoRedirect = false };
    using var client = new HttpClient(handler) { BaseAddress = new Uri(Environment.GetEnvironmentVariable("ADAM_TEST_URL")
        ?? throw new InvalidOperationException("Укажите ADAM_TEST_URL запущенного сайта.")) };
    foreach (var (legacyPath, webpPath) in ReadingArtwork.LegacyPaths)
    {
        using var redirect = await client.GetAsync(legacyPath);
        Check(redirect.StatusCode == System.Net.HttpStatusCode.MovedPermanently && redirect.Headers.Location?.ToString() == webpPath,
            "Старый адрес рисунка не перенаправляется на WebP.");
        using var head = await client.SendAsync(new HttpRequestMessage(HttpMethod.Head, legacyPath));
        Check(head.StatusCode == System.Net.HttpStatusCode.MovedPermanently && head.Headers.Location?.ToString() == webpPath,
            "HEAD старого рисунка не сохранил совместимость.");
        using var image = await client.GetAsync(webpPath);
        Check(image.IsSuccessStatusCode && image.Content.Headers.ContentType?.MediaType == "image/webp"
            && (await image.Content.ReadAsByteArrayAsync()).AsSpan().SequenceEqual(
                File.ReadAllBytes(Path.Combine("IronLanguage.Web", "wwwroot", webpPath.TrimStart('/')))),
            "WebP не отдаётся с правильным типом и содержимым.");
    }
    using var missing = await client.GetAsync("/images/reading/missing-interior-v1.png");
    Check(missing.StatusCode == System.Net.HttpStatusCode.NotFound, "Неизвестное имя не должно перенаправляться.");
}
Check(publishedSeeds.Length == 3 && publishedSeeds.All(seed => seed.Material.TranslationReviewed), "Нужны три публичных сида.");
Check(publishedSeeds.Single(seed => seed.Material.Title == "Школьник").Material.Chapters[0].Translation.Split('\n')[1] == "— Сын Тола.",
    "В переводе изменено имя Тола.");
var testamentTranslation = publishedSeeds.Single(seed => seed.Material.Title == "Завещание").Material.Chapters[0].Translation;
Check(testamentTranslation.Contains("словно плачущей") && testamentTranslation.Contains("поминальной песни"), "Не сохранены уточнения перевода Завещания.");
var authorization = Attribute.GetCustomAttribute(typeof(ReadingPreviewController), typeof(AuthorizeAttribute)) as AuthorizeAttribute;
Check(authorization?.Roles == "Editor", "Непроверенные переводы должны быть доступны только редактору.");
var cache = Attribute.GetCustomAttribute(typeof(ReadingPreviewController), typeof(ResponseCacheAttribute)) as ResponseCacheAttribute;
Check(cache is { NoStore: true, Location: ResponseCacheLocation.None }, "Нельзя кешировать защищённый предпросмотр.");
Check(drafts.Select(draft => draft.Title).SequenceEqual(new[]
{
    "Школьник", "Шалун", "Завещание", "Раздумье", "Надежда", "Желание", "Прощай!", "Мать сирот"
}), "Состав произведений изменился.");
Check(drafts.Sum(draft => draft.Original.Split('\n').Count(line => line.Length > 0)) == 214,
    "Потеряны строки оригинала.");
foreach (var draft in drafts)
{
    Check(!draft.Original.Contains('æ') && !draft.Original.Contains('Æ'), "В оригинале осталась латинская буква-двойник.");
    Check(!draft.Original.Contains('⚠'), "Замечание попало в оригинал.");
    Check(draft.CoverImagePath != draft.IllustrationImagePath, "Обложка и рисунок внутри должны отличаться.");
    Check(draft.Original.Split('\n').Length == draft.Translation.Split('\n').Length, "Нарушена построчность.");
    var imported = ReadingSeedService.Build(draft);
    Check(imported.Id == ReadingSeedService.Build(draft).Id, "Импорт должен использовать стабильный ID.");
    Check(!imported.Material.TranslationReviewed, "Черновой перевод нельзя считать проверенным.");
    Check(imported.Material.Chapters[0].Translation == draft.Translation && imported.Material.LiteraryTranslation == "",
        "Перевод импорта должен принадлежать главе.");
    Check(string.Concat(imported.Material.Chapters[0].Tokens.Select(token => token.Text)) == draft.Original,
        "Токенизация изменила пробелы или строки оригинала.");
    Check(ReadingContent.ValidIllustrations(imported.Material.Illustrations!, imported.Material.Chapters), "Иллюстрация не прошла проверку.");
}
var sample = ReadingSeedService.Build(drafts[0]).Material;
var illustration = sample.Illustrations![0];
var cover = BookCoverDesign.ForTitle(sample.Title);
Check(BookCoverDesign.IsValid(cover), "Обложка по умолчанию должна быть читаемой.");
foreach (var pattern in new[] { "grid", "waves", "diamonds", "zigzag", "rings" })
    Check(BookCoverDesign.IsValid(cover with { Pattern = pattern, PatternArea = "full" }), "Новый принт не сохраняется.");
Check(!BookCoverDesign.IsValid(cover with { PatternArea = "url(test)" }), "Принята неизвестная область принта.");
Check(BookCoverDesign.Read("{\"background\":\"#E6EDDC\",\"textColor\":\"#173F31\",\"accent\":\"#7D9568\",\"font\":\"serif\",\"pattern\":\"dots\"}", sample.Title)
    is { PatternArea: "corner", Font: "serif", Pattern: "dots" }, "Старое оформление обложки потеряно.");
Check(cover == BookCoverDesign.ForTitle(sample.Title), "Начальное оформление обложки должно быть стабильным.");
foreach (var draft in drafts) Check(BookCoverDesign.IsValid(BookCoverDesign.ForTitle(draft.Title)), "Нечитаемая палитра существующего произведения.");
Check(!BookCoverDesign.IsValid(cover with { Background = "url(https://example.com/image.png)" }), "Принят URL вместо цвета.");
Check(!BookCoverDesign.IsValid(cover with { TextColor = "#ffffff;display:none" }), "Принят CSS вместо цвета.");
Check(!BookCoverDesign.IsValid(cover with { Accent = "#FFFFFF\n" }), "Принят лишний перенос в цвете.");
Check(!BookCoverDesign.IsValid(cover with { Font = "unknown" }), "Принят неизвестный шрифт.");
Check(!BookCoverDesign.IsValid(cover with { Pattern = "<script>" }), "Принят неизвестный принт.");
Check(!BookCoverDesign.IsValid(cover with { Background = "#FFFFFF", TextColor = "#FFFFFF" }), "Принято нечитаемое название.");
Check(Math.Abs(BookCoverDesign.Contrast("#000000", "#FFFFFF") - 21) < .001, "Неправильно вычислен контраст.");
Check(BookCoverDesign.Read("{broken", sample.Title) == cover, "Старая повреждённая настройка должна безопасно заменяться начальным оформлением.");
var designedSample = sample with { CoverDesign = cover with { Font = "serif", Pattern = "arches" } };
var designedForm = EditorFormModel.FromPayload("book", JsonSerializer.Serialize(designedSample, new JsonSerializerOptions(JsonSerializerDefaults.Web)));
Check(designedForm.CoverFont == "serif" && designedForm.CoverPattern == "arches" && designedForm.CoverBackground == cover.Background,
    "Форма потеряла оформление обложки.");
Check(!EditorFormModel.FromPayload("book", JsonSerializer.Serialize(sample with { TranslationReviewed = true },
    new JsonSerializerOptions(JsonSerializerDefaults.Web))).TranslationReviewed, "Изменённый перевод должен проверяться при публикации новой версии.");
var legacySample = sample with { LiteraryTranslation = "Старый перевод", Chapters = [sample.Chapters[0] with { Translation = "" }] };
var legacyForm = EditorFormModel.FromPayload("book", JsonSerializer.Serialize(legacySample, new JsonSerializerOptions(JsonSerializerDefaults.Web)));
Check(legacyForm.LiteraryTranslation == "" && JsonSerializer.Deserialize<MaterialChapter[]>(legacyForm.ChaptersJson,
    new JsonSerializerOptions(JsonSerializerDefaults.Web))![0].Translation == "Старый перевод", "Старый перевод единственной главы потерян.");
var untranslatedChapter = sample.Chapters[0] with { Id = Guid.NewGuid(), Number = 2, Translation = "" };
var mixedSample = sample with { Chapters = [sample.Chapters[0], untranslatedChapter], LiteraryTranslation = "Общий перевод старой книги" };
var mixedForm = EditorFormModel.FromPayload("book", JsonSerializer.Serialize(mixedSample, new JsonSerializerOptions(JsonSerializerDefaults.Web)));
var mixedChapters = JsonSerializer.Deserialize<MaterialChapter[]>(mixedForm.ChaptersJson, new JsonSerializerOptions(JsonSerializerDefaults.Web))!;
Check(mixedChapters[0].Translation == sample.Chapters[0].Translation && mixedChapters[1].Translation == "",
    "Переводы глав перемешаны или пустой перевод подменён.");
Check(mixedForm.LiteraryTranslation == mixedSample.LiteraryTranslation, "Общий перевод старой многоглавой книги должен сохраняться.");
Check(!ReadingContent.ValidIllustrations([illustration with { AfterLine = -1 }], sample.Chapters), "Принята отрицательная строка рисунка.");
Check(!ReadingContent.ValidIllustrations([illustration with { ChapterId = Guid.NewGuid() }], sample.Chapters), "Принята чужая глава рисунка.");
Check(!ReadingContent.ValidIllustrations([illustration with { AfterLine = 50000 }], sample.Chapters), "Принята строка за концом текста.");
Check(ReadingContent.ValidIllustrations([illustration with { Description = "" }], sample.Chapters), "Пустое описание рисунка не должно мешать сохранению.");
Check(!ReadingContent.ValidImagePath("https://example.com/image.png"), "Принят внешний путь рисунка.");
Check(!ReadingContent.ValidImagePath("/media/books/../escape.png"), "Принят выход из каталога картинок.");
Check(!ReadingContent.ValidImagePath("/images/reading/schoolboy-interior-v1.png?x=1"), "Принят query в пути картинки.");
Check(!ReadingContent.ValidImagePath("/media/books/00000000000000000000000000000000.svg"), "Принят SVG вместо растрового файла.");
Check(ReadingContent.ValidImagePath("/media/books/00000000000000000000000000000000.webp"), "Отклонён допустимый путь загруженного рисунка.");
Check(EditorFormModel.FromPayload("book", JsonSerializer.Serialize(sample, new JsonSerializerOptions(JsonSerializerDefaults.Web)))
    is { TranslationReviewed: false, IllustrationsJson.Length: > 2 }, "Форма потеряла статус или иллюстрации.");

if (args.Contains("--database"))
{
    var connection = Environment.GetEnvironmentVariable("ConnectionStrings__Adam")
        ?? throw new InvalidOperationException("Загрузите локальную настройку БД.");
    await using var db = new AdamDbContext(new DbContextOptionsBuilder<AdamDbContext>().UseNpgsql(connection).Options);
    Check(!db.Database.HasPendingModelChanges(), "Снимок модели не согласован.");
    var expectedIds = drafts.Select(draft => ReadingSeedService.Build(draft).Id).ToArray();
    var books = await db.Books.AsNoTracking().Include(book => book.Chapters).Where(book => expectedIds.Contains(book.Id)).ToListAsync();
    Check(books.Count == 8 && books.All(book => book.Published), "Исходная подборка потеряна.");
    var selectedSlugs = new[] { "schoolboy", "mischief", "testament" };
    var selectedIds = drafts.Where(draft => selectedSlugs.Contains(draft.Slug)).Select(draft => ReadingSeedService.Build(draft).Id).ToHashSet();
    var catalog = new EfCatalogRepository(db);
    var visibleBooks = (await catalog.Books()).Where(book => expectedIds.Contains(book.Id)).ToList();
    Check(visibleBooks.Count == 3 && selectedIds.SetEquals(visibleBooks.Select(book => book.Id)),
        "В каталоге должны остаться только Школьник, Шалун и Завещание.");
    Check(books.All(book => book.Archived == !selectedIds.Contains(book.Id)), "Отложенные произведения должны оставаться в архиве.");
    Check(books.All(book => book.TranslationReviewed == selectedIds.Contains(book.Id)), "Только три выбранных перевода должны быть доступны читателям.");
    foreach (var draft in drafts)
    {
        var imported = ReadingSeedService.Build(draft);
        var stored = books.Single(book => book.Id == imported.Id);
        Check(stored.Chapters.Single().Id == imported.Material.Chapters[0].Id
            && string.Concat(JsonSerializer.Deserialize<MaterialToken[]>(stored.Chapters.Single().TokensJson,
                new JsonSerializerOptions(JsonSerializerDefaults.Web))!.Select(token => token.Text)) == draft.Original,
            "Сокращение каталога изменило ID главы или текст произведения.");
        if (!selectedIds.Contains(stored.Id)) Check(await catalog.Book(stored.Id) is null, "Архивный текст доступен через публичный каталог.");
    }
    Check(books.Where(book => !selectedIds.Contains(book.Id)).All(book => book.LiteraryTranslation == "" && book.DraftTranslation.Length > 0), "Черновой перевод попал в опубликованное поле.");
    Check(publishedSeeds.All(seed => books.Single(book => book.Id == seed.Id).Chapters.Single().Translation == seed.Material.Chapters[0].Translation),
        "Сиды не применены к переводам глав.");
    var positions = await db.ReadingPositions.AsNoTracking().ToListAsync();
    var revisionCount = await db.ContentRevisions.CountAsync();
    var editorId = await db.Users.Where(user => db.UserRoles.Any(ur => ur.UserId == user.Id && db.Roles.Any(r => r.Id == ur.RoleId && (r.Name == "Editor" || r.Name == "Admin")))).Select(user => user.Id).FirstAsync();
    var result = await new EfReadingLibraryRepository(db).ReplaceLibrary(drafts.Select(ReadingSeedService.Build).ToArray(), editorId, CancellationToken.None);
    Check(result is { Added: 0, Archived: 0 }, "Повторный импорт изменил библиотеку.");
    Check(await db.ContentRevisions.CountAsync() == revisionCount, "Повторный импорт изменил историю.");
    Check((await db.ReadingPositions.AsNoTracking().OrderBy(position => position.UserId).ThenBy(position => position.BookId).ToListAsync())
        .Select(position => JsonSerializer.Serialize(position)).SequenceEqual(positions.OrderBy(position => position.UserId).ThenBy(position => position.BookId)
            .Select(position => JsonSerializer.Serialize(position))), "Импорт изменил сохранённые позиции.");
    await using var transaction = await db.Database.BeginTransactionAsync();
    var repository = new EfEditorRepository(db);
    var temporaryChapterId = Guid.NewGuid();
    var temporaryMaterial = sample with { Chapters = [sample.Chapters[0] with { Id = temporaryChapterId }, untranslatedChapter],
        Illustrations = [illustration with { ChapterId = temporaryChapterId }] };
    var temporaryId = await repository.Create("book", JsonSerializer.Serialize(temporaryMaterial, new JsonSerializerOptions(JsonSerializerDefaults.Web)));
    var changedMaterial = temporaryMaterial with { Illustrations = [illustration with { ChapterId = temporaryChapterId, AfterLine = 0, Description = "Проверка рисунка" }],
        CoverDesign = designedSample.CoverDesign };
    Check(await repository.UpdateDraft("book", temporaryId, JsonSerializer.Serialize(changedMaterial, new JsonSerializerOptions(JsonSerializerDefaults.Web))),
        "Не удалось обновить черновик с рисунком.");
    var saved = await repository.Material("book", temporaryId);
    var restored = JsonSerializer.Deserialize<BookMaterial>(saved!.PayloadJson, new JsonSerializerOptions(JsonSerializerDefaults.Web))!;
    Check(restored.Illustrations![0] is { AfterLine: 0, Description: "Проверка рисунка" } && !restored.TranslationReviewed,
        "Сохранение черновика потеряло иллюстрацию или статус перевода.");
    Check(restored.CoverDesign == designedSample.CoverDesign, "Сохранение черновика потеряло обложку.");
    Check(restored.Chapters[0].Translation == sample.Chapters[0].Translation && restored.Chapters[1].Translation == "",
        "Сохранение изменило необязательные переводы глав.");
    var temporaryBook = await db.Books.Include(book => book.Chapters).SingleAsync(book => book.Id == temporaryId);
    var shelf = new EfReadingLibraryRepository(db);
    Check(!await shelf.Opened(editorId, temporaryId, temporaryChapterId, default)
        && !(await shelf.Shelf(editorId, default)).Any(b => b.Id == temporaryId), "Черновик попал в историю чтения.");
    temporaryBook.Published = true;
    await db.SaveChangesAsync();
    var api = new LearningApiController(new EfCatalogRepository(db), null!, null!, new DictionaryService(db), null!)
        { ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() } };
    async Task<JsonElement> BookResponse()
    {
        var response = await api.Book(temporaryId, CancellationToken.None) as OkObjectResult;
        return JsonSerializer.SerializeToElement(response!.Value, new JsonSerializerOptions(JsonSerializerDefaults.Web));
    }
    var guestResponse = await BookResponse();
    var guestShelf = (await shelf.Shelf(null, default)).Single(b => b.Id == temporaryId);
    Check(guestShelf.ChapterIds.SequenceEqual(new[] { temporaryChapterId, untranslatedChapter.Id })
        && guestShelf.TranslationCount == 0 && guestShelf.Recent is null, "Гость получил черновой перевод или чужую историю.");
    Check(!await shelf.Opened(editorId, temporaryId, sample.Chapters[0].Id, default), "Сохранена глава от другой книги.");
    Check(await shelf.Opened(editorId, temporaryId, temporaryChapterId, default)
        && (await shelf.Shelf(editorId, default)).Single(b => b.Id == temporaryId).Recent?.ChapterId == temporaryChapterId,
        "Первое открытие без словарной подсказки не попало в недавние.");
    var readingProgress = new EfProgressRepository(db);
    await readingProgress.SaveReadingPosition(editorId, temporaryId, untranslatedChapter.Id, 1);
    Check(await shelf.Opened(editorId, temporaryId, temporaryChapterId, default)
        && (await readingProgress.ReadingPosition(editorId, temporaryId)) is { TokenIndex: 1 } bookmark
        && bookmark.ChapterId == untranslatedChapter.Id, "Запоздалое открытие сбросило главу или закладку.");
    foreach (var reader in new Guid?[] { null, Guid.NewGuid() })
        Check((await shelf.Shelf(reader, default)).Single(b => b.Id == temporaryId).Recent is null,
            "Открытия другого читателя попали в каталог.");
    Check(guestResponse.GetProperty("chapters").EnumerateArray().All(chapter => chapter.GetProperty("translation").GetString() == ""),
        "Гость получил непроверенный перевод главы.");
    api.HttpContext.User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.Role, "Editor")], "test"));
    Check((await BookResponse()).GetProperty("chapters")[0].GetProperty("translation").GetString() == sample.Chapters[0].Translation,
        "Редактор не получил черновой перевод главы.");
    // Seed a revision inside the rollback transaction; StartRevision owns its own transaction.
    var revision = new ContentRevision { Kind = "book", ContentId = temporaryId, EditorId = editorId,
        Version = 2, BaseVersion = 1, PayloadJson = saved.PayloadJson };
    db.ContentRevisions.Add(revision);
    await db.SaveChangesAsync();
    var revisionMaterial = changedMaterial with { Chapters = [changedMaterial.Chapters[0] with { Translation = "Проверка новой версии" }, untranslatedChapter] };
    Check(await repository.UpdateRevision(revision.Id, JsonSerializer.Serialize(revisionMaterial,
        new JsonSerializerOptions(JsonSerializerDefaults.Web))), "Не удалось сохранить перевод новой версии.");
    Check((await BookResponse()).GetProperty("chapters")[0].GetProperty("translation").GetString() == sample.Chapters[0].Translation,
        "Черновик новой версии изменил опубликованный перевод.");
    temporaryBook.TranslationReviewed = true;
    await db.SaveChangesAsync();
    api.HttpContext.User = new ClaimsPrincipal(new ClaimsIdentity());
    var reviewedResponse = await BookResponse();
    Check((await shelf.Shelf(editorId, default)).Single(b => b.Id == temporaryId).TranslationCount == 1,
        "Перевод части книги ошибочно распространён на все главы.");
    temporaryBook.Archived = true;
    await db.SaveChangesAsync();
    Check(!await shelf.Opened(editorId, temporaryId, temporaryChapterId, default)
        && !(await shelf.Shelf(editorId, default)).Any(b => b.Id == temporaryId), "Архивная книга осталась в недавних.");
    temporaryBook.Archived = false;
    await db.SaveChangesAsync();
    Check(reviewedResponse.GetProperty("chapters")[0].GetProperty("translation").GetString() == sample.Chapters[0].Translation
        && reviewedResponse.GetProperty("chapters")[1].GetProperty("translation").GetString() == "",
        "После проверки переводы глав должны оставаться независимыми.");
    var seedRepository = new EfReadingLibraryRepository(db);
    var temporarySeeds = publishedSeeds.Select(seed =>
    {
        var chapterId = Guid.NewGuid();
        return seed with { Id = Guid.NewGuid(), Material = seed.Material with
        { Chapters = [seed.Material.Chapters[0] with { Id = chapterId }], Illustrations = [] } };
    }).ToArray();
    var legacySeed = temporarySeeds[0];
    var legacyMaterial = legacySeed.Material with { Chapters = [legacySeed.Material.Chapters[0] with { Translation = "" }],
        TranslationReviewed = false, LiteraryTranslation = legacySeed.PreviousTranslation };
    var legacyId = await repository.Create("book", JsonSerializer.Serialize(legacyMaterial, new JsonSerializerOptions(JsonSerializerDefaults.Web)));
    temporarySeeds[0] = legacySeed with { Id = legacyId };
    var legacyBook = await db.Books.SingleAsync(book => book.Id == legacyId);
    legacyBook.Published = true;
    var userDraft = legacyMaterial with { Title = "Пользовательский черновик", CoverDesign = designedSample.CoverDesign };
    var userRevision = new ContentRevision { Kind = "book", ContentId = legacyId, BaseVersion = 1, Version = 2,
        EditorId = editorId, PayloadJson = JsonSerializer.Serialize(userDraft, new JsonSerializerOptions(JsonSerializerDefaults.Web)) };
    db.ContentRevisions.Add(userRevision);
    var seedPosition = new ReadingPosition { UserId = editorId, BookId = legacyId, ChapterId = legacyMaterial.Chapters[0].Id,
        TokenIndex = 3, UpdatedAt = DateTimeOffset.UtcNow };
    db.ReadingPositions.Add(seedPosition);
    await db.SaveChangesAsync();
    var positionBeforeSeed = JsonSerializer.Serialize(seedPosition);
    var seeded = await seedRepository.PublishSeeds(temporarySeeds, editorId, CancellationToken.None);
    Check(seeded is { Added: 2, Updated: 1, Unchanged: 0 }, "Сиды должны создать недостающие произведения и обновить исходный перевод.");
    Check(legacyBook.Version == 2 && legacyBook.Chapters.Single().Translation == temporarySeeds[0].Material.Chapters[0].Translation
        && legacyBook.TranslationReviewed, "Перевод не опубликован новой версией.");
    var retainedDraft = JsonSerializer.Deserialize<BookMaterial>(userRevision.PayloadJson, new JsonSerializerOptions(JsonSerializerDefaults.Web))!;
    Check(userRevision.BaseVersion == 2 && userRevision.Version == 3 && retainedDraft.Title == userDraft.Title
        && retainedDraft.CoverDesign == userDraft.CoverDesign && retainedDraft.Chapters[0].Translation == temporarySeeds[0].Material.Chapters[0].Translation,
        "Пользовательский черновик потерян или не перенесён на новую версию.");
    Check(JsonSerializer.Serialize(seedPosition) == positionBeforeSeed, "Сиды изменили позицию чтения.");
    var seedHistoryCount = await db.ContentRevisions.CountAsync();
    var repeatedSeeds = await seedRepository.PublishSeeds(temporarySeeds, editorId, CancellationToken.None);
    Check(repeatedSeeds is { Added: 0, Updated: 0, Unchanged: 3 } && await db.ContentRevisions.CountAsync() == seedHistoryCount,
        "Повторные сиды изменили историю или создали дубликаты.");
    var archivedSeed = await db.Books.SingleAsync(book => book.Id == temporarySeeds[1].Id);
    archivedSeed.Archived = true;
    legacyBook.Chapters.Single().Translation = "Редакторская правка после сидов";
    await db.SaveChangesAsync();
    await seedRepository.PublishSeeds(temporarySeeds, editorId, CancellationToken.None);
    Check(archivedSeed.Archived && legacyBook.Chapters.Single().Translation == "Редакторская правка после сидов",
        "Повторные сиды отменили архивирование или правку редактора.");
    var publishMaterial = sample with { Chapters = [sample.Chapters[0] with { Id = Guid.NewGuid() }], Illustrations = [], TranslationReviewed = false };
    var publishId = await repository.Create("book", JsonSerializer.Serialize(publishMaterial, new JsonSerializerOptions(JsonSerializerDefaults.Web)));
    Check(await repository.PublishDraft("book", publishId, editorId), "Проверенная перед публикацией книга не опубликована.");
    Check((await db.Books.AsNoTracking().SingleAsync(book => book.Id == publishId)).TranslationReviewed,
        "Подтверждение публикации не подтвердило перевод.");
    Check(!await repository.PublishDraft("book", publishId, editorId), "Повторная публикация создала дубликат.");
    var publishedRevision = new ContentRevision { Kind = "book", ContentId = publishId, BaseVersion = 1, Version = 2, EditorId = editorId,
        PayloadJson = JsonSerializer.Serialize(publishMaterial with { TranslationReviewed = false }, new JsonSerializerOptions(JsonSerializerDefaults.Web)) };
    db.ContentRevisions.Add(publishedRevision); await db.SaveChangesAsync();
    Check(await repository.PublishRevision(publishedRevision.Id), "Новая версия с проверенным переводом не опубликована.");
    Check(JsonSerializer.Deserialize<BookMaterial>(publishedRevision.PayloadJson, new JsonSerializerOptions(JsonSerializerDefaults.Web))!.TranslationReviewed,
        "В истории остался неподтверждённый перевод после публикации.");
    var warningId = await repository.Create("book", JsonSerializer.Serialize(publishMaterial with { Chapters = [publishMaterial.Chapters[0] with
        { Id = Guid.NewGuid(), Translation = "⚠ Нужно проверить" }] }, new JsonSerializerOptions(JsonSerializerDefaults.Web)));
    Check(!await repository.PublishDraft("book", warningId, editorId), "Опубликована строка с предупреждением.");
    var wordleData = JsonSerializer.Deserialize<WordleData>(File.ReadAllText(Path.Combine(Directory.GetCurrentDirectory(), "IronLanguage.Web/Data/wordle/words.json")),
        new JsonSerializerOptions(JsonSerializerDefaults.Web))!;
    var wordleWord = wordleData.Answers.Single(word => word.Word == "тӕмӕн");
    var dictionaryPath = Path.Combine(Directory.GetCurrentDirectory(), "IronLanguage.Web/Data/ossetian-russian-dictionary.csv");
    var wordleSource = DictionaryService.ReadWordleSource(dictionaryPath, wordleWord);
    Check(wordleSource is { Russian: "излучение" }, "Источник ответа Wordle не найден.");
    Check(DictionaryService.ReadWordleSource(dictionaryPath, wordleWord with { Word = "хӕдон" }) is null,
        "Принят ответ, не совпадающий с исходным словом.");
    Check(DictionaryService.ReadWordleSource(dictionaryPath, wordleWord with { Russian = "неверный перевод" }) is null,
        "Принят неподтверждённый перевод ответа.");
    var sourceRepository = new EfDictionarySourceRepository(db);
    var firstSenseId = await sourceRepository.EnsureSense(wordleSource!, DictionaryService.Key(wordleWord.Word));
    var repeatedSenseId = await sourceRepository.EnsureSense(wordleSource!, DictionaryService.Key(wordleWord.Word));
    Check(firstSenseId is not null && firstSenseId == repeatedSenseId, "Повторное сохранение создаёт дубликаты источника.");
    var savedAnswerId = await new DictionaryService(db).EnsureSavedWord(firstSenseId!.Value, default);
    Check(savedAnswerId is not null && await new EfProgressRepository(db).AddWord(editorId, savedAnswerId.Value), "Ответ Wordle не добавлен в личный словарь.");
    Check(await new EfProgressRepository(db).AddWord(editorId, savedAnswerId!.Value)
        && await db.SavedWords.CountAsync(saved => saved.UserId == editorId && saved.WordId == savedAnswerId) == 1,
        "Повторное сохранение ответа не идемпотентно.");
    await transaction.RollbackAsync();
}
var temporary = Path.GetTempFileName();
try
{
    void Reject(ReadingDraft[] value, string message)
    {
        File.WriteAllText(temporary, JsonSerializer.Serialize(value, new JsonSerializerOptions(JsonSerializerDefaults.Web)));
        try { ReadingDraftCatalog.Read(temporary); }
        catch (InvalidDataException) { checks++; return; }
        throw new InvalidOperationException(message);
    }

    Reject(drafts[..7], "Не отклонена неполная подборка.");
    Reject([drafts[0], .. drafts[1..7], drafts[0]], "Не отклонён повтор произведения.");
    var changed = drafts.ToArray();
    changed[0] = drafts[0] with { Slug = "../escape" };
    Reject(changed, "Не отклонён неверный идентификатор.");
    changed[0] = drafts[0] with { Translation = drafts[0].Translation + "\n" };
    Reject(changed, "Не отклонён лишний перенос.");
    changed[0] = drafts[0] with { IllustrationAfterLine = -1 };
    Reject(changed, "Не отклонена неверная позиция рисунка.");
    changed[0] = drafts[0] with { CoverImagePath = "https://example.com/cover.png" };
    Reject(changed, "Не отклонена внешняя обложка.");
    changed[0] = drafts[0] with { SourceUrl = "javascript:alert(1)" };
    Reject(changed, "Не отклонён опасный источник.");
    changed[0] = drafts[0] with { Original = "" };
    Reject(changed, "Не отклонён пустой оригинал.");
    changed[0] = drafts[0] with { Title = "</script><script>alert(1)</script>" };
    var json = JsonSerializer.Serialize(changed, new JsonSerializerOptions(JsonSerializerDefaults.Web));
    Check(!json.Contains("</script>", StringComparison.OrdinalIgnoreCase), "JSON должен безопасно встраиваться в Razor.");
}
finally { File.Delete(temporary); }
Console.WriteLine($"Reading checks: {checks} passed.");
