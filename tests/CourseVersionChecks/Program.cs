using IronLanguage.Db;
using IronLanguage.Web.Services;
using IronLanguage.Web.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Identity;

var count = 0;
void Check(bool value, string message) { if (!value) throw new Exception(message); count++; }
foreach (var code in new[] { "", "Iron", "Dval", "Kudar" })
{
    var dialogue = DialogueScript.Parse("Буквы", code, 1, "Собеседник", "Собеседник: Ӕ\nУченик:", "2 | free | ӕ | | 2 | нет");
    Check(dialogue.Material?.Dialect == code, "Диалог потерял вариант осетинского: " + code);
}
Check(!ExerciseDialects.Valid("unknown"), "Неизвестный вариант разрешён");
Check(ExerciseHeading.Read("matching", """{"pairs":[{"left":"Семья","right":"Ключ"}],"distractors":["Подсказка"]}""")
    .Detail == "Найдите пары: Семья", "Парное задание раскрыло соответствие");
Check(ExerciseHeading.Read("grouping", """{"groups":["Семья","Школа"],"words":[{"text":"Ответ","group":0}]}""")
    .Detail == "Группы: Семья, Школа", "Карточка группы включает слова с ответами");
Check(ExerciseHeading.Read("picture", """{"mode":"free","word":"Секрет","caption":"Ответ"}""").Detail ==
    "Напишите слово по картинке", "Карточка раскрыла подпись к картинке");
Check(ExerciseHeading.Read("dialogue", """{"characters":[{"name":"Алан"}],"player":{"name":"Мадина"},"turns":[{"answer":"Ответ"}]}""") is
    { Detail: "Комикс: Алан, Мадина", Comic: true }, "Карточка диалога раскрыла ответ или потеряла вид");
Check(ExerciseHeading.Read("grammar", """{"prompt":"Ӕз ___ иронау.","blank":"___","correct":"дзурын"}""").Detail ==
    "Ӕз … иронау.", "В задании на форму нет пропуска");
Check(ExerciseHeading.Grammar("Не выдавать полное предложение", "___") == "Вставьте пропущенную форму" &&
    ExerciseHeading.Read("matching", "{").Detail == null, "Повреждённая карточка раскрыла условие");
Check(ExerciseHeading.Grouping([new string('ӕ', 100), "Школа"]) is { Length: 80 } compactTitle && compactTitle.EndsWith('…'),
    "Автоматическое название выходит за границу");
var draft = new CourseDraft("Проверка Ӕ/ӕ", "Описание", [new(Guid.NewGuid(), "Модуль", [new(Guid.NewGuid(), "Урок", [new(Guid.NewGuid(), "theory", "Теория", "Текст")])])]);
CourseAuthoringService.Validate(draft, true);
var describedExercise = new CourseDraftBlock(Guid.NewGuid(), "audio", "Авторское название", "Описание Ӕ")
    { MaterialId = Guid.NewGuid() };
var exerciseDraft = draft with { Modules = [draft.Modules[0] with {
    Lessons = [draft.Modules[0].Lessons[0] with { Blocks = [describedExercise] }]
}] };
CourseAuthoringService.Validate(exerciseDraft, true);
var reopenedExercise = JsonSerializer.Deserialize<CourseDraft>(
    JsonSerializer.Serialize(exerciseDraft, CourseAuthoringService.JsonOptions),
    CourseAuthoringService.JsonOptions)!.Modules[0].Lessons[0].Blocks[0];
Check(reopenedExercise.Title == describedExercise.Title && reopenedExercise.Text == describedExercise.Text,
    "Название и описание упражнения должны сохраняться в JSON курса");
Check(CourseRichText.PlainText(reopenedExercise) == describedExercise.Text,
    "Подготовка публикации должна сохранять описание упражнения");
foreach (var invalid in new[] { draft with { Modules = [] }, draft with { Title = "" }, draft with { AuthorName = new string('а', 151) }, draft with { Modules = [draft.Modules[0], draft.Modules[0]] } })
{
    var rejected = false;
    try { CourseAuthoringService.Validate(invalid, true); } catch (ArgumentException) { rejected = true; }
    Check(rejected, "Некорректный курс прошёл проверку");
}
var module = draft.Modules[0];
var lesson = module.Lessons[0];
var block = lesson.Blocks[0];
var fingerprintMethod = typeof(CourseLearningService).GetMethod("Fingerprint",
    System.Reflection.BindingFlags.Static | System.Reflection.BindingFlags.NonPublic)!;
string Fingerprint(CourseDraftBlock value) => (string)fingerprintMethod.Invoke(null, [value])!;
var publishedExercise = describedExercise with { PublishedExercise = new Exercise {
    RussianPrompt = "Подсказка", OssetianAnswer = "Ӕз", TokensJson = "[\"Ӕз\"]"
} };
Check(Fingerprint(publishedExercise) == Fingerprint(publishedExercise with { Text = "Новое описание", Title = "Новое название" }),
    "Описание и название упражнения не должны сбрасывать зачёт");
Check(Fingerprint(publishedExercise) != Fingerprint(publishedExercise with { MaterialId = Guid.NewGuid() }),
    "Замена упражнения должна сбрасывать зачёт");
Check(Fingerprint(publishedExercise) != Fingerprint(publishedExercise with {
    PublishedExercise = new Exercise { RussianPrompt = "Подсказка", OssetianAnswer = "Другое", TokensJson = "[\"Ӕз\"]" }
}), "Изменение ответа должно сбрасывать зачёт");
var publishedActivity = describedExercise with {
    Kind = "picture", PublishedActivity = new EditorMaterial("picture", Guid.NewGuid(), true, 1, "{\"word\":\"Ӕз\"}")
};
Check(Fingerprint(publishedActivity) != Fingerprint(publishedActivity with {
    PublishedActivity = publishedActivity.PublishedActivity! with { PayloadJson = "{\"word\":\"Другое\"}" }
}), "Изменение содержимого задания должно сбрасывать зачёт");
Check(Fingerprint(block) != Fingerprint(block with { Text = "Изменённая теория" }),
    "Изменение текста теории должно сбрасывать зачёт");
var formatting = JsonSerializer.Deserialize<JsonElement>("""{"ops":[{"insert":"Текст","attributes":{"bold":true}}]}""");
Check(Fingerprint(publishedExercise) == Fingerprint(publishedExercise with { RichText = formatting }),
    "Оформление описания упражнения не должно сбрасывать зачёт");
Check(Fingerprint(block) != Fingerprint(block with { RichText = formatting }),
    "Изменение форматирования теории должно сбрасывать зачёт");
var photo = new CourseTheoryMedia(new string('a', 32) + ".png", "Подпись", "Описание");
IllustrationMedia[] gallery = [new(new string('f', 32) + ".webp", "Утро", "Первый вид", "center"), new(new string('e', 32) + ".webp", "Вечер", "Второй вид", "right")];
var galleryJson = IllustrationMedia.Serialize(gallery);
var originalPrint = Fingerprint(publishedExercise);
publishedExercise.PublishedExercise!.IllustrationsJson = galleryJson;
Check(Fingerprint(publishedExercise) != originalPrint, "Замена изображений не обновляет зачёт задания");
publishedExercise.PublishedExercise.IllustrationsJson = "[]";
var otherPhoto = new CourseTheoryMedia(new string('b', 32) + ".jpg", Alt: "Второе изображение");
var video = new CourseTheoryMedia(new string('c', 32) + ".mp4");
Check(CourseTheoryMediaStore.IsPuzzleVideo(video.File) && CourseTheoryMediaStore.IsPuzzleVideo(new string('d', 32) + ".webm"),
    "Видеопазл не принимает допустимое имя MP4 или WebM");
Check(!CourseTheoryMediaStore.IsPuzzleVideo(photo.File) && !CourseTheoryMediaStore.IsPuzzleVideo("../" + video.File) &&
    !CourseTheoryMediaStore.IsPuzzleVideo(null), "Видеопазл принимает картинку, внешний путь или пустое имя");
CourseDraft WithTheory(CourseDraftBlock theory) => draft with { Modules = [module with {
    Lessons = [lesson with { Blocks = [theory] }]
}] };
var legacyTheory = block with { TheoryMedia = photo };
var galleryTheory = block with { TheoryImages = [photo, otherPhoto] };
foreach (var mediaBlock in new[] { legacyTheory, galleryTheory,
    galleryTheory with { Text = "", TheoryImages = [photo with { Alt = "" }, otherPhoto with { Alt = "", Caption = "" }] },
    block with { TheoryMedia = video } })
{
    var mediaDraft = WithTheory(mediaBlock);
    CourseAuthoringService.Validate(mediaDraft, true);
    var restored = JsonSerializer.Deserialize<CourseDraft>(
        JsonSerializer.Serialize(mediaDraft, CourseAuthoringService.JsonOptions), CourseAuthoringService.JsonOptions)!
        .Modules[0].Lessons[0].Blocks[0];
    Check(mediaBlock.Attachments().SequenceEqual(restored.Attachments()), "Вложения меняются при сохранении снимка");
    Check(Fingerprint(mediaBlock) == Fingerprint(restored), "Перечитывание вложений не должно сбрасывать зачёт");
}
Check(Fingerprint(galleryTheory) == Fingerprint(galleryTheory with { TheoryImages = [otherPhoto, photo with { Caption = "Новая подпись" }] }),
    "Порядок и подпись изображений не должны сбрасывать зачёт");
Check(Fingerprint(galleryTheory) != Fingerprint(legacyTheory), "Изменение набора изображений должно влиять на зачёт");
foreach (var invalidGallery in new[] {
    galleryTheory with { TheoryImages = [photo, video] },
    galleryTheory with { TheoryImages = [photo, photo] },
    galleryTheory with { TheoryMedia = video },
    galleryTheory with { TheoryImages = [photo, otherPhoto with { File = "../escape.jpg" }] }
})
{
    var rejected = false;
    try { CourseAuthoringService.Validate(WithTheory(invalidGallery), true); } catch (ArgumentException) { rejected = true; }
    Check(rejected, "Некорректная карусель прошла проверку");
}
var rich = block with { RichText = JsonSerializer.SerializeToElement(new { ops = new[] { new { insert = "Ӕ ӕ\n", attributes = new { bold = true, color = "#173f32", size = "22px" } } } }) };
Check(CourseRichText.PlainText(rich) == "Ӕ ӕ", "Форматирование потеряло осетинские символы");
var formatted = JsonSerializer.Deserialize<JsonElement>("""{"ops":[{"insert":"Ӕ ӕ"},{"insert":"\n","attributes":{"align":"center","indent":2}}]}""");
Check(CourseRichText.PlainText(block with { RichText = formatted }) == "Ӕ ӕ", "Разметка абзаца исказила текст");
CourseAuthoringService.Validate(draft with { Outcomes = "Ӕ ӕ", OutcomesRichText = formatted }, true);
foreach (var unsafeJson in new[] { "{\"ops\":[{\"insert\":{\"image\":\"https://example.invalid/x\"}}]}", "{\"ops\":[{\"insert\":\"x\",\"attributes\":{\"link\":\"javascript:alert(1)\"}}]}", "{\"ops\":[{\"insert\":\"x\",\"attributes\":{\"color\":\"url(x)\"}}]}", "{\"ops\":[{\"delete\":1}]}" })
{
    var rejected = false;
    try { CourseRichText.PlainText(block with { RichText = JsonSerializer.Deserialize<JsonElement>(unsafeJson) }); } catch (ArgumentException) { rejected = true; }
    Check(rejected, "Опасное оформление прошло проверку");
}
foreach (var invalidBlock in new[] { block with { Kind = "unknown" }, block with { Id = Guid.Empty }, block with { Text = "" } })
{
    var rejected = false;
    try { CourseAuthoringService.Validate(draft with { Modules = [module with { Lessons = [lesson with { Blocks = [invalidBlock] }] }] }, true); }
    catch (ArgumentException) { rejected = true; }
    Check(rejected, "Неполный или неподдерживаемый блок опубликован");
}
CourseAuthoringService.Validate(draft with { Modules = [] }, false);
const string phraseLines = "  Æз\u00a0дзурын   иронау | Я говорю по-осетински \r\n\r\nӔз цæуын\tЯ иду";
var parsedPhrases = CoursePhraseBatch.Parse(phraseLines);
Check(parsedPhrases.Length == 2 && parsedPhrases[0].Tokens.SequenceEqual(["Ӕз", "дзурын", "иронау"]) &&
    parsedPhrases[0].OssetianAnswer == "Ӕз дзурын иронау" && parsedPhrases[1].OssetianAnswer == "Ӕз цӕуын" &&
    parsedPhrases[1].RussianPrompt == "Я иду", "Пакет изменил порядок, регистр, Ӕ/ӕ или состав ответа");
foreach (var invalid in new[] { "", "Ӕз | Я", "Ӕз цӕуын | ", "Ӕз цӕуын | Я иду | лишнее",
    "Ӕз цӕуын\tЯ иду\tлишнее", "Ӕз цӕуын | Я\0иду", $"Ӕз цӕуын | {new string('я', 151)}",
    $"Ӕз {new string('а', 81)} | Я иду", string.Join(' ', Enumerable.Repeat("Ӕз", 31)) + " | Я",
    string.Join('\n', Enumerable.Repeat("Ӕз цӕуын | Я иду", 31)) })
{
    var rejected = false;
    try { CoursePhraseBatch.Parse(invalid); } catch (ArgumentException) { rejected = true; }
    Check(rejected, "Некорректный список принят");
}
try { CoursePhraseBatch.Parse(phraseLines + "\nошибка\nвторая"); Check(false, "Список принят частично"); }
catch (ArgumentException e) { Check(e.Message.Contains("Строка 4") && e.Message.Contains("Строка 5"), "Нет номеров ошибочных строк"); }
foreach (var target in new[] { lesson with { Id = Guid.NewGuid() }, lesson with { LibraryVersionId = Guid.NewGuid() },
    lesson with { Blocks = Enumerable.Range(0, 99).Select(_ => block with { Id = Guid.NewGuid() }).ToArray() } })
{
    var data = draft with { Modules = [module with { Lessons = [target] }] };
    var rejected = false;
    try { CoursePhraseBatch.Prepare(new Course { DraftJson = JsonSerializer.Serialize(data) }, lesson.Id, phraseLines); }
    catch (ArgumentException) { rejected = true; }
    Check(rejected, "Список можно отправить в отсутствующий, связанный или переполненный урок");
}
var modelOptions = new DbContextOptionsBuilder<AdamDbContext>().UseNpgsql("Host=localhost;Database=model_check").Options;
using (var modelDb = new AdamDbContext(modelOptions))
{
    await DialogueComicChecks.Run(modelDb, Check);
    Check(!modelDb.Database.HasPendingModelChanges(), "Снимок миграции не соответствует модели");
    var enrollmentModel = modelDb.Model.FindEntityType(typeof(CourseEnrollment))!;
    Check(enrollmentModel.GetIndexes().Any(x => x.IsUnique && x.Properties.Select(p => p.Name).SequenceEqual(new[] { "UserId", "CourseId" })), "Нет защиты от двойной записи");
    Check(enrollmentModel.GetForeignKeys().Any(x => x.Properties.Select(p => p.Name).SequenceEqual(new[] { "VersionId", "CourseId" })), "Не защищена принадлежность версии курсу");
}
if (args.Contains("--rules-only")) { Console.WriteLine($"Проверок правил и модели: {count}. БД не использовалась."); return; }
var connection = Environment.GetEnvironmentVariable("ConnectionStrings__Adam") ?? throw new Exception("Загрузите локальную настройку БД.");
var source = new NpgsqlConnectionStringBuilder(connection);
if (source.Host is not ("localhost" or "127.0.0.1" or "::1")) throw new Exception("Тест разрешён только в локальной БД.");
var schema = "course_version_check_" + Guid.NewGuid().ToString("N");
await using var control = new NpgsqlConnection(connection);
await control.OpenAsync();
await using (var command = new NpgsqlCommand($"CREATE SCHEMA \"{schema}\"", control)) await command.ExecuteNonQueryAsync();
Process? site = null;
string? browserAudioFile = null;
string? dialectAudioFile = null;
DirectoryInfo? browserTheoryMedia = null;
try
{
    var isolated = new NpgsqlConnectionStringBuilder(connection) { SearchPath = schema }.ConnectionString;
    var options = new DbContextOptionsBuilder<AdamDbContext>().UseNpgsql(isolated, o => o.MigrationsHistoryTable("__EFMigrationsHistory", schema)).Options;
    await using var db = new AdamDbContext(options);
    var migrator = db.GetService<IMigrator>();
    await migrator.MigrateAsync("20261114221728_CoursePracticeSession");
    var legacyOwner = new UserAccount { Email = "legacy@example.invalid" };
    db.Users.Add(legacyOwner);
    await db.SaveChangesAsync();
    var legacyCourse = new Course { OwnerId = legacyOwner.Id };
    db.Courses.Add(legacyCourse);
    await db.SaveChangesAsync();
    var unchanged = describedExercise with { Id = Guid.NewGuid(), MaterialId = Guid.NewGuid() };
    var legacyDraft = draft with { Modules = [module with
        { Lessons = [lesson with { Blocks = [describedExercise, unchanged, block] }] }] };
    var legacyVersion = new CourseVersion { CourseId = legacyCourse.Id, Number = 1, PublishedAt = DateTimeOffset.UtcNow.AddDays(-1),
        SnapshotJson = JsonSerializer.Serialize(legacyDraft, CourseAuthoringService.JsonOptions) };
    db.CourseVersions.Add(legacyVersion);
    await db.SaveChangesAsync();
    var linkedPractice = new CoursePracticeRun { UserId = legacyOwner.Id };
    var orphanPractice = new CoursePracticeRun { UserId = legacyOwner.Id };
    var legacySession = new CourseLessonSession { UserId = legacyOwner.Id, CourseId = legacyCourse.Id, VersionId = legacyVersion.Id,
        LessonId = Guid.NewGuid(), AttemptIdsJson = JsonSerializer.Serialize<Guid?[]>([linkedPractice.Id, null]) };
    db.AddRange(linkedPractice, orphanPractice, legacySession);
    await db.SaveChangesAsync();
    await migrator.MigrateAsync("20261206074224_PersonalVocabularyWords");
    var legacyMaterialId = Guid.NewGuid();
    await db.Database.ExecuteSqlInterpolatedAsync($"""
        INSERT INTO "CourseMaterialAccesses" ("Kind", "MaterialId", "OwnerId", "InCatalog", "Shared", "Blocked")
        VALUES ('word', {legacyMaterialId}, {legacyOwner.Id}, false, false, false)
        """);
    await migrator.MigrateAsync("20261214163528_CourseBlockDiscussions");
    var sent = DateTimeOffset.UtcNow.AddHours(-2);
    await db.Database.ExecuteSqlInterpolatedAsync($"""
        INSERT INTO "CourseBlockComments" ("CourseId", "BlockId", "UserId", "Text", "CreatedAt")
        VALUES ({legacyCourse.Id}, {describedExercise.Id}, {legacyOwner.Id}, 'До замены', {sent}),
               ({legacyCourse.Id}, {unchanged.Id}, {legacyOwner.Id}, 'Без замены', {sent}),
               ({legacyCourse.Id}, {block.Id}, {legacyOwner.Id}, 'Теория', {sent})
        """);
    var replacementId = Guid.NewGuid();
    var replacementVersion = new CourseVersion { CourseId = legacyCourse.Id, Number = 2, SourceDraftStamp = 1,
        SnapshotJson = legacyVersion.SnapshotJson.Replace(describedExercise.MaterialId!.Value.ToString(), replacementId.ToString()) };
    db.CourseVersions.Add(replacementVersion);
    await db.SaveChangesAsync();
    await db.Database.ExecuteSqlInterpolatedAsync($"""
        INSERT INTO "CourseBlockComments" ("CourseId", "BlockId", "UserId", "Text", "CreatedAt")
        VALUES ({legacyCourse.Id}, {describedExercise.Id}, {legacyOwner.Id}, 'После замены', {replacementVersion.PublishedAt.AddSeconds(1)})
        """);
    await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO \"CourseRatings\" (\"CourseId\", \"UserId\", \"Score\") VALUES ({legacyCourse.Id}, {legacyOwner.Id}, 4)");
    await migrator.MigrateAsync();
    Check(await db.CourseMaterialAccesses.AnyAsync(x => x.MaterialId == legacyMaterialId && x.Dialect == null && !x.Shared && !x.InCatalog),
        "Миграция автоматически назначила вариант или открыла старое задание");
    var migrated = await db.CourseBlockComments.AsNoTracking().ToDictionaryAsync(c => c.Text, c => c.MaterialId);
    Check(migrated["До замены"] == describedExercise.MaterialId && migrated["После замены"] == replacementId,
        "Миграция перепутала старый и новый материалы одного блока");
    Check(migrated["Без замены"] == unchanged.MaterialId && migrated["Теория"] == null,
        "Миграция потеряла ветку неизменённого блока или назначила материал теории");
    var upgradedThread = new CourseDiscussion(legacyCourse.Id, replacementVersion.Id, describedExercise.Id, replacementId, null);
    var upgradedComments = new EfCourseDiscussionRepository(db);
    Check((await upgradedComments.Read(upgradedThread, null, default)).Comments.Single().Text == "После замены" &&
        (await upgradedComments.Read(upgradedThread with { BlockId = unchanged.Id, MaterialId = unchanged.MaterialId }, null, default))
            .Comments.Single().Text == "Без замены", "Чтение после миграции смешало ветки");
    Check(await db.CourseRatings.AnyAsync(r => r.CourseId == legacyCourse.Id && r.Score == 4 && r.Text == null && !r.Hidden && r.ReviewId != Guid.Empty),
        "Миграция отзывов не сохранила ранее выставленную оценку");
    Check(await db.CoursePracticeRuns.AnyAsync(run => run.Id == linkedPractice.Id && run.SessionId == legacySession.Id) &&
        !await db.CoursePracticeRuns.AnyAsync(run => run.Id == orphanPractice.Id), "Миграция потеряла используемую практику или оставила сироту");
    Check(await new EfCourseRepository(db).Delete(legacyCourse.Id, legacyOwner.Id, 0, CancellationToken.None) == true,
        "Не удалось удалить учебные данные после проверки миграции");
    Check(!db.Database.HasPendingModelChanges(), "Модель расходится с миграцией");
    var owner = new UserAccount { Email = "owner@example.invalid" };
    var other = new UserAccount { Email = "other@example.invalid" };
    var learner = new UserAccount { Email = "learner@example.invalid" };
    db.Users.AddRange(owner, other, learner); await db.SaveChangesAsync();
    var repo = new EfCourseRepository(db);
    var ct = CancellationToken.None;
    var reviewRepository = new EfWordReviewRepository(db);
    var reviewService = new WordReviewService(reviewRepository, TimeProvider.System);
    var wordClock = DateTimeOffset.UtcNow;
    var personal = await reviewRepository.AddPersonalWord(learner.Id, "ӕвзаг", "язык", wordClock, ct);
    var duplicate = await reviewRepository.AddPersonalWord(learner.Id, "ӕвзаг", "язык", wordClock, ct);
    Check(personal.Created && !duplicate.Created && personal.WordId == duplicate.WordId, "Повторное сохранение создало дубликат личного слова");
    Check((await reviewRepository.Page(learner.Id, "", "all", "recent", 1, 30, ct)).Items.Any(w => w.WordId == personal.WordId)
        && (await reviewRepository.Page(other.Id, "", "all", "recent", 1, 30, ct)).Items.All(w => w.WordId != personal.WordId),
        "Нарушена видимость личного слова в словаре");
    Check((await reviewService.Start(learner.Id, "new", ct)).Card?.WordId == personal.WordId
        && (await reviewRepository.Sources(other.Id, ct)).Count == 0, "Личное слово попало в занятие не того пользователя");
    var personalSession = (await reviewService.Current(learner.Id, ct))!;
    Check((await reviewService.Command(learner.Id, personalSession.Id, new(personalSession.Index, "reveal"), ct))?.Card?.Translation == "язык",
        "Тренировка не открыла перевод личного слова");
    var personalEditor = new EfEditorRepository(db);
    var personalProgress = new EfProgressRepository(db);
    Check(await new EfCatalogRepository(db).Word(personal.WordId, ct) is null
        && await personalEditor.Material("word", personal.WordId, ct) is null
        && !await personalProgress.AddWord(other.Id, personal.WordId, ct)
        && !await personalProgress.RemoveWord(other.Id, personal.WordId, ct),
        "Личное слово доступно через общий словарь, редактор или чужой аккаунт");
    Check(await personalProgress.RemoveWord(learner.Id, personal.WordId, ct)
        && !await db.Words.AnyAsync(w => w.Id == personal.WordId, ct), "Личное слово не удалено из словаря");
    var mediaTest = Directory.CreateTempSubdirectory("adam-course-cleanup-");
    try
    {
        string CreateFile(bool old)
        {
            var file = Path.Combine(mediaTest.FullName, Guid.NewGuid().ToString("N") + ".png");
            File.WriteAllBytes(file, [1]);
            if (old) File.SetLastWriteTimeUtc(file, DateTime.UtcNow.AddDays(-2));
            return file;
        }
        var unused = CreateFile(true);
        var shared = CreateFile(true);
        var recent = CreateFile(false);
        db.LibraryLessons.Add(new LibraryLesson { OwnerId = owner.Id, LessonJson = JsonSerializer.Serialize(new { file = Path.GetFileName(shared) }) });
        await db.SaveChangesAsync(ct);
        Check(await CourseMediaCleanup.Run(repo, [mediaTest.FullName], false, ct) == 1 && File.Exists(unused), "Проверка очистки изменила файлы");
        Check(await CourseMediaCleanup.Run(repo, [mediaTest.FullName], true, ct) == 1 &&
            !File.Exists(unused) && File.Exists(shared) && File.Exists(recent), "Очистка затронула используемое или недавнее вложение");
        await db.LibraryLessons.Where(x => x.OwnerId == owner.Id).ExecuteDeleteAsync(ct);
    }
    finally { mediaTest.Delete(recursive: true); }
    var service = new CourseAuthoringService(repo);

    // Старую версию черновика можно прочитать, даже если сегодня её нельзя сохранить.
    async Task CheckSettingIssues(CourseDraft legacy, params string[] fields)
    {
        var old = new Course { OwnerId = owner.Id, DraftJson = JsonSerializer.Serialize(legacy, CourseAuthoringService.JsonOptions) };
        var issues = await service.PublicationIssues(old, ct);
        Check(issues.Length == fields.Length && fields.All(key => issues.Any(i => i.Target == key
            && i.ModuleId is null && i.LessonId is null && i.BlockId is null)),
            "Проблема настроек потерялась либо попала в исправный блок: " + string.Join(", ", fields));
        var rejected = false;
        try { CourseAuthoringService.Validate(legacy, true); } catch (ArgumentException) { rejected = true; }
        Check(rejected, "Публикация приняла недопустимые параметры: " + string.Join(", ", fields));
    }
    await CheckSettingIssues(draft with { Level = "Устаревший" }, "level");
    await CheckSettingIssues(draft with { Theme = "old", CoverPath = "old.jpg", AuthorName = new string('а', 151),
        Title = "", Outcomes = new string('о', 3001), Description = "" }, "theme", "cover", "authorName", "title", "outcomes", "description");
    var badFormat = JsonSerializer.Deserialize<JsonElement>("""{"ops":[{"delete":1}]}""");
    await CheckSettingIssues(draft with { OutcomesRichText = badFormat }, "outcomes");
    await CheckSettingIssues(draft with { DescriptionRichText = badFormat }, "description");

    var course = await service.Create(owner.Id, draft, ct);
    Check(await repo.Owned(course.Id, other.Id, ct) is null, "Чужой черновик доступен");
    Check(await repo.Enroll(course.Id, learner.Id, ct) is null, "Запись на черновик разрешена");
    Check(await service.Publish(course.Id, other.Id, 0, true, ct) is null, "Чужая публикация разрешена");
    var first = (await service.Publish(course.Id, owner.Id, 0, true, ct))!;
    Check((await service.Publish(course.Id, owner.Id, 0, true, ct))!.Id == first.Id, "Повтор создал вторую публикацию");
    var enrolled = (await repo.Enroll(course.Id, learner.Id, ct))!;
    Check((await repo.Enroll(course.Id, learner.Id, ct))!.Id == enrolled.Id, "Повтор создал вторую запись");
    Check(await repo.ForLearner(course.Id, other.Id, ct) is null, "Чужая запись доступна");
    Check(await service.Save(course.Id, other.Id, 0, draft, ct) is null, "Чужое сохранение разрешено");
    var changed = draft with { Title = "Новая версия", Modules = [new(Guid.NewGuid(), "Другой модуль", draft.Modules[0].Lessons)] };
    Check(await service.Save(course.Id, owner.Id, 0, changed, ct) is not null, "Черновик не сохранён");
    Check(await service.Save(course.Id, owner.Id, 0, draft, ct) is null, "Устаревшая вкладка перезаписала черновик");
    Check(await service.Publish(course.Id, owner.Id, 0, true, ct) is null, "Опубликована устаревшая проверка");
    var second = (await service.Publish(course.Id, owner.Id, 1, true, ct))!;
    Check(second.Number == 2 && second.Id != first.Id, "Не создана новая редакция");
    Check((await repo.ForLearner(course.Id, learner.Id, ct))!.SnapshotJson == first.SnapshotJson, "Программа ученика изменилась");
    Check((await repo.Enroll(course.Id, other.Id, ct))!.VersionId == second.Id, "Новый ученик не получил новую версию");
    Check(await db.CourseVersions.CountAsync() == 2 && await db.CourseEnrollments.CountAsync() == 2, "Дубликаты результатов");
    // Separate contexts simulate requests arriving together, rather than sharing EF's change tracker.
    async Task<Guid> EnrollAgain()
    {
        await using var concurrent = new AdamDbContext(options);
        return (await new EfCourseRepository(concurrent).Enroll(course.Id, owner.Id, ct))!.Id;
    }
    Check((await Task.WhenAll(EnrollAgain(), EnrollAgain(), EnrollAgain())).Distinct().Count() == 1, "Гонка создала дубликат записи");
    async Task<Guid> PublishAgain()
    {
        await using var concurrent = new AdamDbContext(options);
        return (await new CourseAuthoringService(new EfCourseRepository(concurrent)).Publish(course.Id, owner.Id, 1, true, ct))!.Id;
    }
    Check((await Task.WhenAll(PublishAgain(), PublishAgain())).All(id => id == second.Id), "Гонка создала лишнюю публикацию");
    var catalog = new EfCatalogRepository(db);
    var startingCount = (await catalog.ExerciseCounts(ct)).GetValueOrDefault("audio");
    var publicExercise = new Exercise { Kind = "audio", RussianPrompt = "Проверка счётчика",
        Transcript = "скрытая расшифровка", OssetianAnswer = "тайный ответ" };
    async Task<bool> ListedAudio() => (await catalog.FindExercises(publicExercise.Id.ToString(), "", 1, ct)).Items.Any();
    db.Exercises.Add(publicExercise);
    await db.SaveChangesAsync(ct);
    Check((await catalog.ExerciseCounts(ct)).GetValueOrDefault("audio") == startingCount, "Черновик попал в счётчик");
    Check(!await ListedAudio(), "Черновик попал в поиск");
    publicExercise.Published = true;
    await db.SaveChangesAsync(ct);
    Check((await catalog.ExerciseCounts(ct)).GetValueOrDefault("audio") == startingCount + 1, "Публикация не попала в счётчик");
    Check(await ListedAudio(), "Публикация не попала в поиск");
    Check((await catalog.FindExercises("скрытая расшифровка", null, 1, ct)).Items.Length == 0 &&
        (await catalog.FindExercises("тайный ответ", null, 1, ct)).Items.Length == 0, "Поиск раскрыл расшифровку или ответ");
    Check((await catalog.FindExercises("ПРОВЕРКА СЧЁТЧИКА", "none", 1, ct)).Items is [{ Dialect: null }] &&
        (await catalog.FindExercises("Проверка счётчика", "Iron", 1, ct)).Items.Length == 0, "Изначально неизвестный диалект присвоен старой записи");
    var exerciseAccess = new CourseMaterialAccess { Kind = "audio", MaterialId = publicExercise.Id, OwnerId = owner.Id, InCatalog = false };
    db.CourseMaterialAccesses.Add(exerciseAccess);
    await db.SaveChangesAsync(ct);
    Check((await catalog.ExerciseCounts(ct)).GetValueOrDefault("audio") == startingCount, "Скрытый материал попал в счётчик");
    Check(!await ListedAudio(), "Скрытый материал попал в поиск");
    exerciseAccess.InCatalog = true;
    exerciseAccess.Blocked = true;
    await db.SaveChangesAsync(ct);
    Check((await catalog.ExerciseCounts(ct)).GetValueOrDefault("audio") == startingCount, "Заблокированный материал попал в счётчик");
    Check(!await ListedAudio(), "Заблокированный материал попал в поиск");
    exerciseAccess.Blocked = false;
    publicExercise.Archived = true;
    await db.SaveChangesAsync(ct);
    Check((await catalog.ExerciseCounts(ct)).GetValueOrDefault("audio") == startingCount, "Архивный материал попал в счётчик");
    Check(!await ListedAudio(), "Архивный материал попал в поиск");
    var progress = new EfProgressRepository(db);
    using var guests = new GuestLearningStore();
    var learning = new LearningService(catalog, progress, guests);
    var lessons = new EfCourseLearningRepository(db);
    var runner = new CourseLearningService(repo, lessons, progress, learning, guests);
    var unordered = await lessons.Start(new CourseLessonSession { UserId = learner.Id, CourseId = course.Id, VersionId = first.Id, LessonId = Guid.NewGuid() }, [], ct)
        ?? throw new InvalidOperationException("Не создана тестовая сессия курса.");
    Check(await lessons.Advance(learner.Id, unordered.Id, 2, 3, null, ct), "Не сохранён просмотр последнего блока");
    var unorderedState = (await lessons.Session(learner.Id, unordered.Id, ct))!;
    Check(unorderedState.Step == 0 && unorderedState.CompletedAt is null && unorderedState.CompletedSteps.Contains(2), "Просмотр последнего блока завершил весь урок");
    Check(!await lessons.Advance(other.Id, unordered.Id, 0, 3, null, ct), "Чужой прогресс изменён");
    await lessons.Advance(learner.Id, unordered.Id, 0, 3, null, ct);
    await lessons.Advance(learner.Id, unordered.Id, 1, 3, null, ct);
    Check((await lessons.Session(learner.Id, unordered.Id, ct))!.Step == 3, "Не учтён ранее просмотренный блок");
    Check(await lessons.Advance(learner.Id, unordered.Id, 2, 3, null, ct), "Повтор просмотра не идемпотентен");
    await db.CourseLessonSessions.Where(s => s.Id == unordered.Id).ExecuteDeleteAsync(ct);
    var audioExercise = new Exercise { Kind = "listening", Published = true, RussianPrompt = "Тестовый вопрос", AudioPath = $"/media/{Guid.NewGuid():N}.wav", OptionsJson = "[\"Вариант 1\",\"Вариант 2\",\"Вариант 3\",\"Вариант 4\"]", CorrectOption = 2 };
    audioExercise.IllustrationsJson = galleryJson;
    db.Exercises.Add(audioExercise); await db.SaveChangesAsync(ct);
    db.CourseMaterialAccesses.Add(new CourseMaterialAccess { Kind = audioExercise.Kind, MaterialId = audioExercise.Id, OwnerId = owner.Id });
    await db.SaveChangesAsync(ct);
    var audioBlock = new CourseDraftBlock(Guid.NewGuid(), "listening", "Аудирование", "") { MaterialId = audioExercise.Id };
    var audioLesson = new CourseDraftLesson(Guid.NewGuid(), "Урок", [audioBlock]);
    var materialAccess = new EfCourseMaterialRepository(db);
    var damagedGrammar = new Grammar { Title = "Повреждённая форма", ScriptJson = "{", Published = true };
    var damagedPairs = new Matching { Title = "Повреждённые пары", ScriptJson = "{\"pairs\":[null]}", Published = true };
    db.AddRange(damagedGrammar, damagedPairs);
    db.CourseMaterialAccesses.AddRange(
        new CourseMaterialAccess { Kind = "grammar", MaterialId = damagedGrammar.Id, OwnerId = owner.Id },
        new CourseMaterialAccess { Kind = "matching", MaterialId = damagedPairs.Id, OwnerId = owner.Id });
    await db.SaveChangesAsync(ct);
    var materialPage = await materialAccess.Search(owner.Id, null, null, true, 1, ct);
    Check(materialPage.Items.Any(item => item.Id == audioExercise.Id) &&
        materialPage.Items.All(item => item.Id != damagedGrammar.Id && item.Id != damagedPairs.Id),
        "Повреждённый материал нарушил выдачу библиотеки");
    Check(await catalog.Exercise(audioExercise.Id, ct: ct) is null, "Личное упражнение доступно в общем каталоге");
    Check(!await materialAccess.CanReadMedia(audioExercise.AudioPath!, null, ct), "Аудио личного материала выдаётся напрямую");
    Check(await materialAccess.CanReadMedia(audioExercise.AudioPath!, owner.Id, ct), "Автор не может прослушать свой материал");
    var publicWordAudio = $"/media/{Guid.NewGuid():N}.mp3";
    var publishedWord = new WordEntry { Ossetian = "ӕвзаг", Russian = "язык", AudioPath = publicWordAudio, Published = true };
    db.Words.Add(publishedWord);
    await db.SaveChangesAsync(ct);
    db.ContentRevisions.Add(new ContentRevision { Kind = "word", ContentId = publishedWord.Id, PayloadJson = JsonSerializer.Serialize(new WordMaterial("ӕвзаг", "язык", "", publicWordAudio)), Published = true, EditorId = owner.Id });
    db.CourseMaterialAccesses.Add(new CourseMaterialAccess { Kind = "word", MaterialId = publishedWord.Id, OwnerId = owner.Id, InCatalog = true });
    await db.SaveChangesAsync(ct);
    Check(await materialAccess.CanReadMedia(publicWordAudio, null, ct), "Опубликованное слово не отдаёт аудио обычному ученику");
    publishedWord.Archived = true;
    await db.SaveChangesAsync(ct);
    Check(!await materialAccess.CanReadMedia(publicWordAudio, null, ct), "Архивное слово отдаёт аудио обычному ученику");
    var listeningPreview = (await materialAccess.Search(owner.Id, "listening", "вопрос", true, 1, ct)).Items.Single();
    Check(listeningPreview.Id == audioExercise.Id && listeningPreview.Answers.SequenceEqual(["Вариант 3"]), "Предпросмотр аудирования не показывает правильный вариант");
    Check((await materialAccess.Selected(owner.Id, [audioExercise.Id], ct)).Single().Own, "Сохранённое упражнение владельца не найдено");
    Check((await materialAccess.Selected(other.Id, [audioExercise.Id], ct)).Length == 0, "Сведения о личном упражнении доступны другому автору");
    Check((await materialAccess.Search(other.Id, "listening", null, false, 1, ct)).Items.Length == 0, "Другой преподаватель видит личное упражнение");
    var audioNumber = audioExercise.Id.ToString("D");
    Check((await materialAccess.Search(owner.Id, "listening", audioNumber, false, 1, ct)).Items.Single().Id == audioExercise.Id &&
        (await materialAccess.Search(other.Id, "listening", audioNumber, true, 1, ct)).Items.Length == 0,
        "Поиск по номеру должен находить свой материал и соблюдать права доступа");
    Check(!await materialAccess.Configure(other.Id, "listening", audioExercise.Id, true, true, ct), "Чужой преподаватель поменял права");
    var audioAuthor = new CourseAuthoringService(repo, materialAccess, lessons);
    var audioCourse = await audioAuthor.Create(owner.Id, new CourseDraft("Проверка аудирования", "Описание", [new(Guid.NewGuid(), "Модуль", [audioLesson])]), ct);
    await audioAuthor.Publish(audioCourse.Id, owner.Id, audioCourse.DraftStamp, true, ct);
    var borrowedDraft = CourseLearningService.Read((await lessons.Version(audioCourse.Id, null, ct))!);
    await materialAccess.Configure(owner.Id, "listening", audioExercise.Id, false, true, ct);
    Check((await materialAccess.Search(other.Id, "listening", audioNumber, true, 1, ct)).Items.Single().Id == audioExercise.Id,
        "Общий материал должен находиться по номеру из любой вкладки");
    Check(!(await materialAccess.Selected(other.Id, [audioExercise.Id], ct)).Single().Own, "Общий материал не показан как чужой");
    var borrowed = await audioAuthor.Create(other.Id, borrowedDraft, ct);
    Check(await audioAuthor.Publish(borrowed.Id, other.Id, 0, true, ct) is not null, "Разрешённое упражнение не опубликовано");
    await materialAccess.Configure(owner.Id, "listening", audioExercise.Id, false, false, ct);
    Check((await materialAccess.Selected(other.Id, [audioExercise.Id], ct)).Length == 0, "Отзыв не скрыл сведения об упражнении");
    await audioAuthor.Save(borrowed.Id, other.Id, 0, borrowedDraft with { Title = "Изменено описание курса" }, ct);
    Check(await audioAuthor.Publish(borrowed.Id, other.Id, 1, true, ct) is not null, "Отзыв уничтожил опубликованное включение");
    var newInclusionRejected = false;
    try { await audioAuthor.Create(other.Id, borrowedDraft, ct); }
    catch (ArgumentException) { newInclusionRejected = true; }
    Check(newInclusionRejected, "Отозванный материал добавлен в новый курс");
    var audioSession = (await runner.Start(audioCourse.Id, audioLesson.Id, learner.Id, Guid.NewGuid(), ct))!;
    Check(!await runner.Advance(audioSession.Id, audioBlock.Id, learner.Id, Guid.Empty, ct), "Аудирование зачтено без ответа");
    var failedAttempt = JsonSerializer.Deserialize<Guid?[]>(audioSession.AttemptIdsJson)![0]!.Value;
    var imagesRunner = new CourseLearningService(repo, lessons, progress, learning, guests, materialAccess, catalog);
    var listeningCard = JsonSerializer.SerializeToElement(await imagesRunner.State(audioSession.Id, learner.Id, Guid.Empty, ct), CourseAuthoringService.JsonOptions);
    Check(listeningCard.GetProperty("block").GetProperty("card").GetProperty("illustrations").GetArrayLength() == 2 &&
        await db.Attempts.AnyAsync(a => a.Id == failedAttempt && a.IllustrationsJson == galleryJson, ct), "Потеряны фото в аудировании");
    Check(await imagesRunner.IllustrationOwner(audioSession.Id, audioBlock.Id, gallery[0].File, learner.Id, Guid.Empty, ct) == owner.Id &&
        await imagesRunner.IllustrationOwner(audioSession.Id, audioBlock.Id, gallery[0].File, other.Id, Guid.Empty, ct) == null &&
        await imagesRunner.IllustrationOwner(audioSession.Id, audioBlock.Id, otherPhoto.File, learner.Id, Guid.Empty, ct) == null,
        "Курс не ограничивает изображение текущим пользователем и снимком");
    Check(await learning.Answer(learner.Id, failedAttempt, [2], ct) is null, "Упражнение курса доступно через общий API ответов");
    Check(!(await runner.Answer(audioSession.Id, audioBlock.Id, [0], learner.Id, Guid.Empty, ct))!.Correct, "Неверный ответ принят");
    Check(!await runner.Advance(audioSession.Id, audioBlock.Id, learner.Id, Guid.Empty, ct), "Неверный ответ завершил блок");
    Check(!await runner.Retry(audioSession.Id, audioBlock.Id, failedAttempt, other.Id, Guid.Empty, ct), "Чужая попытка заменена");
    Check(await runner.Retry(audioSession.Id, audioBlock.Id, failedAttempt, learner.Id, Guid.Empty, ct), "Повторная попытка не создана");
    var retried = (await lessons.Session(learner.Id, audioSession.Id, ct))!.AttemptIdsJson;
    Check(await runner.Retry(audioSession.Id, audioBlock.Id, failedAttempt, learner.Id, Guid.Empty, ct) && (await lessons.Session(learner.Id, audioSession.Id, ct))!.AttemptIdsJson == retried, "Дубликат заменил новую попытку");
    Check(await db.Attempts.AnyAsync(a => a.Id == failedAttempt && a.Correct == false && a.CompletedAt != null, ct), "История ошибки потеряна");
    var staleRejected = false;
    try { await runner.Answer(audioSession.Id, audioBlock.Id, [0], learner.Id, Guid.Empty, ct, failedAttempt); }
    catch (ArgumentException) { staleRejected = true; }
    Check(staleRejected, "Устаревшая вкладка ответила за новую попытку");
    Check((await runner.Answer(audioSession.Id, audioBlock.Id, [2], learner.Id, Guid.Empty, ct))!.Correct, "Аудирование не проверено");
    Check((await runner.Answer(audioSession.Id, audioBlock.Id, [0], learner.Id, Guid.Empty, ct))!.AlreadySubmitted, "Повтор аудирования изменил результат");
    Check(await runner.Advance(audioSession.Id, audioBlock.Id, learner.Id, Guid.Empty, ct), "Аудирование не завершилось");
    var guestOwner = Guid.NewGuid();
    var guestAudio = (await runner.Start(audioCourse.Id, audioLesson.Id, null, guestOwner, ct))!;
    var guestAttempt = JsonSerializer.Deserialize<Guid?[]>(guestAudio.AttemptIdsJson)![0]!.Value;
    await runner.Answer(guestAudio.Id, audioBlock.Id, [0], null, guestOwner, ct);
    Check(!await runner.Advance(guestAudio.Id, audioBlock.Id, null, guestOwner, ct), "Гостю зачтён неверный ответ");
    Check(await runner.Retry(guestAudio.Id, audioBlock.Id, guestAttempt, null, guestOwner, ct), "Гостевая повторная попытка недоступна");
    Check((await runner.Answer(guestAudio.Id, audioBlock.Id, [2], null, guestOwner, ct))!.Correct && await runner.Advance(guestAudio.Id, audioBlock.Id, null, guestOwner, ct), "Гость не завершил повторную попытку");
    var materialEditor = new EfEditorRepository(db);
    var clipFile = Guid.NewGuid().ToString("N") + ".webm";
    var puzzle = new ExerciseMaterial("video", "Проверка", "Ӕ Б", ["Ӕ", "Б"], [], "", [], clipFile, [["В", "Г"], ["Д", "Е"]]);
    puzzle = puzzle with { Illustrations = gallery };
    var puzzleId = await materialEditor.Create("video", JsonSerializer.Serialize(puzzle, CourseAuthoringService.JsonOptions), ct, owner.Id);
    var videoSnapshot = LearningService.CreateSnapshot(await db.Exercises.AsNoTracking().SingleAsync(e => e.Id == puzzleId, ct), learner.Id);
    Check((await learning.SnapshotCard("video", videoSnapshot, ct)).Illustrations!.SequenceEqual(gallery),
        "Видеопазл потерял галерею при создании попытки");
    var clipReferenced = false;
    await foreach (var document in repo.MediaReferenceDocuments().WithCancellation(ct))
        if (document.Contains(clipFile)) clipReferenced = true;
    Check(clipReferenced, "Очистка хранилища не учитывает видео из черновика");
    Check(await materialEditor.DeleteDraft("video", puzzleId, ct), "Черновик видеопазла не удаляется");
    var archivedBook = new Book { Title = "Проверка удаления из архива", Published = true, Archived = true,
        Chapters = [new BookChapter { Number = 1 }] };
    var protectedBook = new Book { Title = "Произведение с позицией чтения", Published = true, Archived = true };
    var activeBook = new Book { Title = "Опубликованное произведение", Published = true };
    db.Books.AddRange(archivedBook, protectedBook, activeBook);
    db.ReadingPositions.Add(new ReadingPosition { UserId = learner.Id, BookId = protectedBook.Id, ChapterId = Guid.NewGuid() });
    db.ContentRevisions.Add(new ContentRevision { Kind = "book", ContentId = archivedBook.Id, Published = true });
    await db.SaveChangesAsync(ct);
    Check(await materialEditor.DeleteArchived("book", protectedBook.Id, owner.Id, false, ct) == ArchiveDeletionResult.InUse &&
        await db.ReadingPositions.AnyAsync(x => x.BookId == protectedBook.Id, ct), "Удаление должно сохранять книгу с позицией чтения");
    Check(await materialEditor.DeleteArchived("book", activeBook.Id, owner.Id, false, ct) == ArchiveDeletionResult.Unavailable,
        "Удаление из архива не должно удалять опубликованную книгу");
    Check(await materialEditor.DeleteArchived("book", archivedBook.Id, owner.Id, false, ct) == ArchiveDeletionResult.Deleted &&
        !await db.Chapters.AnyAsync(x => x.BookId == archivedBook.Id, ct) &&
        !await db.ContentRevisions.AnyAsync(x => x.ContentId == archivedBook.Id, ct), "Удаление книги и версий из архива");
    Check(await materialEditor.DeleteArchived("book", archivedBook.Id, owner.Id, false, ct) == ArchiveDeletionResult.Unavailable,
        "Повторная отправка удаления должна быть безопасной");
    var playedExercise = new Exercise { Kind = "audio", Published = true, Archived = true };
    var rewardedDialogue = new Dialogue { Published = true, Archived = true };
    var masteredWord = new WordEntry { Published = true, Archived = true };
    var practicedMatching = new Matching { Published = true, Archived = true };
    var unusedGrouping = new Grouping { Published = true, Archived = true };
    db.Exercises.Add(playedExercise);
    db.Dialogues.Add(rewardedDialogue);
    db.Words.Add(masteredWord);
    db.Matchings.Add(practicedMatching);
    db.Groupings.Add(unusedGrouping);
    db.Attempts.Add(new ExerciseAttempt { UserId = learner.Id, ExerciseId = playedExercise.Id });
    db.DialogueRewards.Add(new DialogueReward { UserId = learner.Id, DialogueId = rewardedDialogue.Id });
    db.WordReviewMasteries.Add(new WordReviewMastery { UserId = learner.Id, WordId = masteredWord.Id });
    db.CoursePracticeRuns.Add(new CoursePracticeRun
    {
        UserId = learner.Id,
        StateJson = JsonSerializer.Serialize(new { materialId = practicedMatching.Id, title = unusedGrouping.Id.ToString() })
    });
    db.CourseMaterialAccesses.Add(new CourseMaterialAccess { Kind = "grouping", MaterialId = unusedGrouping.Id, OwnerId = owner.Id });
    await db.SaveChangesAsync(ct);
    foreach (var (kind, id) in new[] { ("audio", playedExercise.Id), ("dialogue", rewardedDialogue.Id),
        ("word", masteredWord.Id), ("matching", practicedMatching.Id) })
        Check(await materialEditor.DeleteArchived(kind, id, owner.Id, true, ct) == ArchiveDeletionResult.InUse,
            $"Материал {kind} используется и должен остаться в архиве");
    Check(await materialEditor.DeleteArchived("grouping", unusedGrouping.Id, other.Id, false, ct) == ArchiveDeletionResult.Forbidden
        && await db.Groupings.AnyAsync(x => x.Id == unusedGrouping.Id, ct), "Чужая группировка осталась в архиве");
    Check(await materialEditor.DeleteArchived("grouping", unusedGrouping.Id, owner.Id, false, ct) == ArchiveDeletionResult.Deleted,
        "Совпадение идентификатора с текстом заголовка не блокирует удаление владельцем");
    var groupingPayload = new GroupingMaterial("Группировка", ["А", "Б"],
        [new("один", 0), new("два", 0), new("три", 1), new("четыре", 1)], []);
    var groupingId = await materialEditor.Create("grouping", JsonSerializer.Serialize(groupingPayload, CourseAuthoringService.JsonOptions), ct, owner.Id);
    Check(await db.CourseMaterialAccesses.AnyAsync(x => x.Kind == "grouping" && x.MaterialId == groupingId && x.OwnerId == owner.Id, ct), "Владелец группировки не сохранён");
    Check(await materialEditor.PublishDraft("grouping", groupingId, owner.Id, ct), "Не опубликована группировка");
    var groupingRevision = (await materialEditor.StartRevision("grouping", groupingId, owner.Id, ct))!.Value;
    var newerGrouping = groupingPayload with { Title = "Новая группировка" };
    var newerGroupingJson = JsonSerializer.Serialize(newerGrouping, CourseAuthoringService.JsonOptions);
    await db.Groupings.Where(x => x.Id == groupingId).ExecuteUpdateAsync(update => update
        .SetProperty(x => x.Version, x => x.Version + 1)
        .SetProperty(x => x.Title, newerGrouping.Title)
        .SetProperty(x => x.ScriptJson, newerGroupingJson), ct);
    Check(!await materialEditor.PublishRevision(groupingRevision, ct), "Устаревшая версия группировки опубликована");
    Check((await materialEditor.Revision(groupingRevision, ct)) is { Published: false }, "Устаревший черновик группировки потерян");
    var currentGrouping = await db.Groupings.AsNoTracking().SingleAsync(x => x.Id == groupingId, ct);
    Check(currentGrouping.Title == newerGrouping.Title && currentGrouping.Version == 2, "Устаревший черновик затёр новую группировку");
    var kinds = new (string Kind, object Payload)[]
    {
        ("audio", new ExerciseMaterial("audio", "Проверка", "Ӕ ӕ", ["Ӕ", "ӕ"], [], "", [], "/media/test.mp3", [["А", "Б"], ["В", "Г"]])),
        ("translation", new ExerciseMaterial("translation", "Проверка фразы", "Ӕ Б Ӕ", ["Ӕ", "Б", "Ӕ", "В"], [], "", [], null)),
        ("choice", new ListeningMaterial("Вопрос", ["Первый", "Второй", "Третий"], 1, "Текст", "Пояснение", null, [1, 2])),
        ("word", new WordMaterial("Ӕ", "Перевод", "Ӕ ӕ", null, "Перевод примера")),
        ("matching", new MatchingMaterial("Пары", [new("А", "Б"), new("В", "Г")], [], [])),
        ("picture", new PictureMaterial("Картинка", "/media/test.png", "Ӕ", "free", [], [])),
        ("grouping", groupingPayload),
        ("grammar", new GrammarMaterial("Форма", "А ___", "___", "ӕ", "Правило", ["А", "Б"], [])),
        ("dialogue", new DialogueMaterial("Диалог", "iron", 1, [new("npc", "Собеседник", "#203F34")],
            [new(1, "npc", "Ӕ"), new(2, "student", "")], [new(2, "choice", ["ӕ"], ["ӕ", "Б"], 2, false)]))
    };
    var practiceBlocks = new List<CourseDraftBlock>();
    var previewAnswers = new Dictionary<string, string[]>
    {
        ["translation"] = ["Ӕ Б Ӕ"], ["choice"] = ["Второй", "Третий"], ["word"] = ["Перевод"], ["audio"] = ["Ӕ ӕ"], ["matching"] = ["А — Б", "В — Г"], ["picture"] = ["Ӕ"],
        ["grouping"] = ["один — А", "два — А", "три — Б", "четыре — Б"],
        ["grammar"] = ["ӕ"], ["dialogue"] = ["2: ӕ"]
    };
    foreach (var (kind, payload) in kinds)
    {
        object illustrated = payload switch
        {
            ExerciseMaterial e => e with { Illustrations = gallery },
            ListeningMaterial l => l with { Illustrations = gallery },
            MatchingMaterial m => m with { Illustrations = gallery },
            GroupingMaterial g => g with { Illustrations = gallery },
            GrammarMaterial g => g with { Illustrations = gallery },
            DialogueMaterial d => d with { Illustrations = gallery },
            _ => payload
        };
        var material = await materialEditor.Create(kind, JsonSerializer.Serialize(illustrated, CourseAuthoringService.JsonOptions), ct, owner.Id);
        Check(await materialEditor.PublishDraft(kind, material, owner.Id, ct), "Не опубликована тестовая версия " + kind);
        var choice = (await materialAccess.Search(owner.Id, kind, null, true, 1, ct)).Items.Single(x => x.Id == material);
        Check(choice.Answers.SequenceEqual(previewAnswers[kind]), "Неверный ответ в предпросмотре: " + kind);
        practiceBlocks.Add(new(Guid.NewGuid(), kind, kind, "") { MaterialId = material });
    }
    var practiceAuthor = new CourseAuthoringService(repo, materialAccess, lessons, materialEditor, new EfLessonLibraryRepository(db));
    var practiceLesson = lesson with { Id = Guid.NewGuid(), Blocks = practiceBlocks.ToArray() };
    var practiceCourse = await practiceAuthor.Create(owner.Id, draft with { Modules = [module with { Lessons = [practiceLesson] }] }, ct);
    Check(await practiceAuthor.Publish(practiceCourse.Id, owner.Id, 0, true, ct) is not null, "Новые типы не опубликованы в курсе");
    var practiceSession = (await runner.Start(practiceCourse.Id, practiceLesson.Id, learner.Id, guestOwner, ct))!;
    foreach (var exercise in practiceBlocks)
    {
        Check(!await runner.Advance(practiceSession.Id, exercise.Id, learner.Id, guestOwner, ct), "Блок зачтён без ответа: " + exercise.Kind);
        var exerciseState = JsonSerializer.SerializeToElement(await runner.State(practiceSession.Id, learner.Id, guestOwner, ct, exercise.Id), CourseAuthoringService.JsonOptions).GetProperty("block");
        if (exercise.Kind is not ("word" or "picture"))
        {
            var isCard = exercise.Kind is "choice" or "translation" or "audio";
            var view = isCard ? exerciseState.GetProperty("card") : exerciseState.GetProperty("practice").GetProperty("board");
            Check(view.GetProperty("illustrations").Deserialize<IllustrationMedia[]>(CourseAuthoringService.JsonOptions)!.SequenceEqual(gallery),
                "Карточка потеряла изображения, подписи или порядок: " + exercise.Kind);
            Check(await imagesRunner.IllustrationOwner(practiceSession.Id, exercise.Id, gallery[1].File, learner.Id, guestOwner, ct) == owner.Id,
                "Недоступно второе фото: " + exercise.Kind);
            if (isCard)
            {
                var attemptId = exerciseState.GetProperty("attemptId").GetGuid();
                Check(await db.Attempts.AnyAsync(a => a.Id == attemptId && a.IllustrationsJson == galleryJson, ct),
                    "Попытка не сохранила фото: " + exercise.Kind);
            }
        }
        if (exercise.Kind == "audio")
        {
            var deck = exerciseState.GetProperty("card").GetProperty("tokens").EnumerateArray().Select(x => x.GetString()).ToArray();
            Check((await runner.Answer(practiceSession.Id, exercise.Id, [Array.IndexOf(deck, "Ӕ"), Array.IndexOf(deck, "ӕ")], learner.Id, guestOwner, ct))!.Correct, "Аудиопазл не проверен");
        }
        else if (exercise.Kind == "choice")
        {
            var card = exerciseState.GetProperty("card");
            Check(card.GetProperty("audioPath").ValueKind == JsonValueKind.Null && card.GetProperty("options").GetArrayLength() == 3 && card.GetProperty("multiple").GetBoolean(),
                "Выбор ответа в курсе требует аудио или потерял варианты");
            Check((await runner.Answer(practiceSession.Id, exercise.Id, [2, 1], learner.Id, guestOwner, ct))!.Correct,
                "Курс не засчитал верный вариант");
            var answered = JsonSerializer.SerializeToElement(await runner.State(practiceSession.Id, learner.Id, guestOwner, ct, exercise.Id), CourseAuthoringService.JsonOptions);
            Check(answered.GetProperty("block").GetProperty("result").GetProperty("transcript").GetString() == "Текст",
                "Текст не появился после ответа в курсе");
        }
        else if (exercise.Kind == "translation")
        {
            var deck = exerciseState.GetProperty("card").GetProperty("tokens").EnumerateArray().Select(x => x.GetString()).ToArray();
            Check(deck.Order().SequenceEqual(new[] { "Ӕ", "Б", "Ӕ", "В" }.Order()), "Перемешивание потеряло повтор или отвлекающее слово");
            var firstWordIndex = Array.IndexOf(deck, "Ӕ");
            var indices = new[] { firstWordIndex, Array.IndexOf(deck, "Б"), Array.LastIndexOf(deck, "Ӕ") };
            Check((await runner.Answer(practiceSession.Id, exercise.Id, indices, learner.Id, guestOwner, ct))!.Correct,
                "Сервер не принял фразу из перемешанных плиток");
        }
        else
        {
            var board = exerciseState.GetProperty("practice").GetProperty("board");
            var input = new CoursePracticeInput(exercise.Id, 0, null, null, null);
            if (exercise.Kind == "word")
                Check(board.GetProperty("example").GetString() == "Ӕ ӕ" &&
                    board.GetProperty("exampleRussian").GetString() == "Перевод примера",
                    "Карточка курса потеряла пример или его перевод");
            if (exercise.Kind == "matching")
            {
                int Right(string word) => board.GetProperty("right").EnumerateArray().Single(x => x.GetProperty("text").GetString() == word).GetProperty("index").GetInt32();
                await runner.PracticeAnswer(practiceSession.Id, input with { Pair = new(0, Right("Б")) }, learner.Id, guestOwner, ct);
                Check(!await runner.Advance(practiceSession.Id, exercise.Id, learner.Id, guestOwner, ct), "Одна пара завершила соотнесение");
                input = input with { Revision = 1, Pair = new(1, Right("Г")) };
            }
            else if (exercise.Kind == "grouping")
            {
                var groups = groupingPayload.Words.ToDictionary(word => word.Text, word => word.Group);
                var tiles = board.GetProperty("tiles").EnumerateArray().ToArray();
                var tileIndex = tiles[0].GetProperty("index").GetInt32();
                var tileGroup = groups[tiles[0].GetProperty("text").GetString()!];
                var wrong = input with { Grouping = new(tileIndex, 1 - tileGroup) };
                Check(await runner.PracticeAnswer(practiceSession.Id, wrong, other.Id, guestOwner, ct) is null,
                    "Чужая группировка приняла ответ");
                await runner.PracticeAnswer(practiceSession.Id, wrong, learner.Id, guestOwner, ct);
                var stale = JsonSerializer.SerializeToElement(
                    await runner.PracticeAnswer(practiceSession.Id, wrong, learner.Id, guestOwner, ct));
                Check(stale.GetProperty("stale").GetBoolean(), "Повторный запрос группировки принят");
                Check(!await runner.Advance(practiceSession.Id, exercise.Id, learner.Id, guestOwner, ct),
                    "Неверный ответ завершил группировку");
                for (var i = 0; i < tiles.Length; i++)
                    await runner.PracticeAnswer(practiceSession.Id, input with
                    {
                        Revision = i + 1,
                        Grouping = new(tiles[i].GetProperty("index").GetInt32(), groups[tiles[i].GetProperty("text").GetString()!])
                    }, learner.Id, guestOwner, ct);
                Check(await runner.Advance(practiceSession.Id, exercise.Id, learner.Id, guestOwner, ct),
                    "Курс не зачёл разложенные слова");
                continue;
            }
            else if (exercise.Kind == "picture") input = input with { Choice = new(null, "Ӕ") };
            else if (exercise.Kind == "grammar")
            {
                var answerOptions = board.GetProperty("options").EnumerateArray().Select(x => x.GetString()).ToArray();
                input = input with { Choice = new(Array.IndexOf(answerOptions, "ӕ"), null) };
            }
            else if (exercise.Kind == "dialogue") input = input with { Dialogue = new DialogueAnswerInput(2, "ӕ", false) };
            Check(await runner.PracticeAnswer(practiceSession.Id, input, other.Id, guestOwner, ct) is null, "Чужое упражнение приняло ответ");
            await runner.PracticeAnswer(practiceSession.Id, input, learner.Id, guestOwner, ct);
        }
        Check(await runner.Advance(practiceSession.Id, exercise.Id, learner.Id, guestOwner, ct), "Успешный ответ не зачёл " + exercise.Kind);
    }
    // Distinct names referenced ONLY by a saved attempt and ONLY by a published course version.
    await using (var transaction = await db.Database.BeginTransactionAsync(ct))
    {
        var folder = Directory.CreateTempSubdirectory("adam-exercise-cleanup-");
        try
        {
            string Reference()
            {
                var file = Path.Combine(folder.FullName, Guid.NewGuid().ToString("N") + ".png");
                File.WriteAllBytes(file, [1]);
                File.SetLastWriteTimeUtc(file, DateTime.UtcNow.AddDays(-2));
                return Path.GetFileName(file);
            }
            var savedAttempt = IllustrationMedia.Serialize([new(Reference())]);
            var savedVersion = JsonSerializer.Serialize(new { illustrations = new[] { new IllustrationMedia(Reference()) } });
            await db.Attempts.Where(a => a.Id == failedAttempt).ExecuteUpdateAsync(s => s.SetProperty(a => a.IllustrationsJson, savedAttempt), ct);
            await db.CourseVersions.Where(v => v.Id == practiceSession.VersionId).ExecuteUpdateAsync(s => s.SetProperty(v => v.SnapshotJson, savedVersion), ct);
            Check(await CourseMediaCleanup.Run(repo, [folder.FullName], false, ct) == 0, "Очистка потеряла ссылку попытки или версии");
        }
        finally { folder.Delete(recursive: true); }
        await transaction.RollbackAsync(ct);
    }
    var analytics = new CourseAnalytics(repo, lessons);
    Check(await analytics.Report(practiceCourse.Id, other.Id, null, 30, 1, ct) is null, "Чужой автор видит отчёт");
    Check(await analytics.Report(practiceCourse.Id, owner.Id, learner.Id, 30, 1, ct) is not null, "Автор не видит результат ученика");
    var oldActivity = DateTimeOffset.UtcNow.AddDays(-40);
    var practiceBlock = practiceBlocks[0].Id;
    var aged = await db.CourseBlockActivities.Where(a => a.CourseId == practiceCourse.Id && a.BlockId == practiceBlock && a.Correct.HasValue)
        .ExecuteUpdateAsync(a => a.SetProperty(row => row.At, oldActivity), ct);
    var report = JsonSerializer.SerializeToElement(await analytics.Report(practiceCourse.Id, owner.Id, null, 7, 1, ct), CourseAuthoringService.JsonOptions);
    var reportBlock = report.GetProperty("blocks").EnumerateArray().Single(x => x.GetProperty("id").GetGuid() == practiceBlock);
    Check(aged > 0 && report.GetProperty("started").GetInt32() == 1 && reportBlock.GetProperty("attempts").GetInt32() == 0,
        "Период отчёта включил старый ответ или исключил ученика");
    var administration = new EfCourseAdministrationRepository(db);
    var discussions = new EfCourseDiscussionRepository(db);
    var notifications = new NotificationService(new EfNotificationRepository(db), lessons, TimeProvider.System);
    var discussionRunner = new CourseLearningService(repo, lessons, progress, learning, guests, materialAccess);
    var practiceThread = (await discussionRunner.Discussion(practiceSession.Id, practiceBlock, learner.Id, guestOwner, ct))!;
    Check(await discussions.Post(practiceThread, "Ӕ и ӕ", ct), "Не удалось написать под заданием");
    var practiceQuestion = (await discussions.Read(practiceThread, null, ct)).Comments.Single().Id;
    Check(await discussions.Post(practiceThread with { Viewer = owner.Id }, "Ответ под заданием", ct, practiceQuestion),
        "Не удалось ответить под заданием");
    var practiceReply = (await discussions.Read(practiceThread, null, ct, practiceQuestion)).Comments.Single().Id;
    Check(await notifications.Find(learner.Id, practiceReply, ct) is { Reply.Unread: true } &&
        await notifications.Find(other.Id, practiceReply, ct) is null && !await notifications.Mark(other.Id, practiceReply, ct),
        "Уведомление доступно не только адресату");
    var initialMaterial = practiceBlocks.Single(x => x.Kind == "translation");
    var alternateMaterial = await materialEditor.Create("translation", JsonSerializer.Serialize(
        new ExerciseMaterial("translation", "Другое задание", "Ӕ Б", ["Ӕ", "Б"], [], "", [], null),
        CourseAuthoringService.JsonOptions), ct, owner.Id);
    Check(await materialEditor.PublishDraft("translation", alternateMaterial, owner.Id, ct), "Не опубликована замена");
    CourseDraft Replacement(CourseDraftBlock exercise) => draft with
        { Modules = [module with { Lessons = [lesson with { Blocks = [exercise, block] }] }] };
    var replacementCourse = await practiceAuthor.Create(owner.Id, Replacement(initialMaterial), ct);
    await practiceAuthor.Publish(replacementCourse.Id, owner.Id, 0, true, ct);
    var oldSession = (await discussionRunner.Start(replacementCourse.Id, lesson.Id, learner.Id, guestOwner, ct))!;
    async Task<CourseDiscussion> DiscussionFor(Guid sessionId, Guid blockId) =>
        (await discussionRunner.Discussion(sessionId, blockId, learner.Id, guestOwner, ct))!;
    var originalThread = await DiscussionFor(oldSession.Id, initialMaterial.Id);
    await discussions.Post(originalThread, "Вопрос о фразе", ct);
    await discussions.Post(await DiscussionFor(oldSession.Id, block.Id), "Вопрос о теории", ct);
    var originalId = (await discussions.Read(originalThread, null, ct)).Comments.Single().Id;
    await discussions.Post(originalThread with { Viewer = owner.Id }, "Старый ответ", ct, originalId);
    var oldReply = (await discussions.Read(originalThread, null, ct, originalId)).Comments.Single().Id;
    Check(await notifications.Find(learner.Id, oldReply, ct) is not null, "Ученик не получил ответ до замены");
    var replaced = await practiceAuthor.Save(replacementCourse.Id, owner.Id, 0,
        Replacement(initialMaterial with { MaterialId = alternateMaterial }), ct);
    await practiceAuthor.Publish(replacementCourse.Id, owner.Id, replaced!.DraftStamp, true, ct);
    var nextSession = (await discussionRunner.Start(replacementCourse.Id, lesson.Id, learner.Id, guestOwner, ct))!;
    var replacedThread = await DiscussionFor(nextSession.Id, initialMaterial.Id);
    Check(await notifications.Find(learner.Id, oldReply, ct) is null, "Старая ссылка открыла другую ветку после замены упражнения");
    Check(replacedThread.BlockId == originalThread.BlockId && replacedThread.MaterialId == alternateMaterial &&
        (await discussions.Read(replacedThread, null, ct)).Comments.Length == 0 &&
        !await discussions.Post(replacedThread, "Ответ на старое задание", ct, originalId) &&
        !await discussions.DeleteOwn(replacedThread, originalId, ct), "Новое упражнение получило ветку старого");
    Check((await discussions.Read(await DiscussionFor(nextSession.Id, block.Id), null, ct)).Comments.Single().Text == "Вопрос о теории",
        "Замена упражнения сбросила обсуждение соседнего блока");
    await repo.Delete(replacementCourse.Id, owner.Id, replaced.DraftStamp, ct);

    var discussionMaterial = practiceBlocks[0].MaterialId!.Value;
    await db.CourseMaterialAccesses.Where(a => a.MaterialId == discussionMaterial).ExecuteUpdateAsync(s => s.SetProperty(a => a.Blocked, true), ct);
    Check(await discussionRunner.Discussion(practiceSession.Id, practiceBlock, learner.Id, guestOwner, ct) is null,
        "Открыто обсуждение заблокированного материала");
    Check(await notifications.Find(learner.Id, practiceReply, ct) is null, "В ленте остался ответ под заблокированным материалом");
    await db.CourseMaterialAccesses.Where(a => a.MaterialId == discussionMaterial).ExecuteUpdateAsync(s => s.SetProperty(a => a.Blocked, false), ct);
    Check(await administration.ChangeCourse(owner.Id, practiceCourse.Id, true, "Проверка блокировки", ct), "Курс не заблокирован");
    Check(await lessons.Version(practiceCourse.Id, learner.Id, ct) is null, "Записанный ученик видит заблокированный курс");
    Check(!await runner.Advance(practiceSession.Id, practiceBlocks[0].Id, learner.Id, guestOwner, ct), "Старая ссылка обошла блокировку курса");
    Check(await discussionRunner.Discussion(practiceSession.Id, practiceBlock, learner.Id, guestOwner, ct) is null &&
        !await discussions.Post(practiceThread, "После блокировки", ct), "Блокировка курса не закрыла обсуждение");
    Check(await notifications.Find(learner.Id, practiceReply, ct) is null && await notifications.Unread(learner.Id, ct) == 0,
        "Уведомления выдали закрытый курс");
    Check(await administration.ChangeCourse(owner.Id, practiceCourse.Id, false, "Проверка разблокировки", ct), "Курс не разблокирован");
    var guestPractice = (await runner.Start(practiceCourse.Id, practiceLesson.Id, null, guestOwner, ct))!;
    var practiceVersion = (await lessons.Snapshot(practiceSession.VersionId, ct))!;
    var practicePreview = (await runner.Start(practiceCourse.Id, practiceLesson.Id, owner.Id, guestOwner, ct, practiceVersion))!;
    var practiceIds = JsonSerializer.Deserialize<Guid?[]>(practiceSession.AttemptIdsJson)!.OfType<Guid>().ToArray();
    var exerciseAttemptCount = await db.Attempts.CountAsync(a => practiceIds.Contains(a.Id), ct);
    Check(await db.CoursePracticeRuns.CountAsync(r => practiceIds.Contains(r.Id) && r.SessionId == practiceSession.Id, ct) == practiceIds.Length - exerciseAttemptCount,
        "Попытки не связаны с сеансом");
    await db.CourseLessonSessions.Where(s => s.Id == practiceSession.Id)
        .ExecuteUpdateAsync(s => s.SetProperty(row => row.AttemptIdsJson, "[\"not-a-guid\"]"), ct);
    Check(await repo.Delete(practiceCourse.Id, other.Id, 0, ct) is null, "Чужой автор удалил курс");
    Check(await repo.Delete(practiceCourse.Id, owner.Id, 1, ct) == false, "Устаревший черновик позволил удалить курс");
    Check(await lessons.Archive(practiceCourse.Id, owner.Id, ct) && await notifications.Find(learner.Id, practiceReply, ct) is not null,
        "Архив не должен отнимать доступ у записанного ученика");
    await using (var transaction = await db.Database.BeginTransactionAsync(ct))
    {
        await db.CourseEnrollments.Where(e => e.CourseId == practiceCourse.Id && e.UserId == learner.Id).ExecuteDeleteAsync(ct);
        Check(await notifications.Find(learner.Id, practiceReply, ct) is null && !await notifications.Mark(learner.Id, practiceReply, ct),
            "Старая сессия открыла уведомления закрытого курса без записи");
        await transaction.RollbackAsync(ct);
    }
    Check(await repo.Delete(practiceCourse.Id, owner.Id, 0, ct) == true, "Владелец не смог удалить архивный курс");
    Check(!await db.CourseBlockComments.AnyAsync(c => c.CourseId == practiceCourse.Id, ct) &&
        !await discussions.Post(practiceThread, "После удаления", ct), "Удаление курса оставило обсуждение");
    Check(await notifications.Find(learner.Id, practiceReply, ct) is null, "Осталась ссылка на удалённый курс");
    Check(await repo.Delete(practiceCourse.Id, owner.Id, 0, ct) is null, "Повторное удаление не распознано");
    Check(await runner.State(practiceSession.Id, learner.Id, guestOwner, ct) is null &&
        await runner.State(guestPractice.Id, null, guestOwner, ct) is null &&
        await runner.State(practicePreview.Id, owner.Id, guestOwner, ct) is null, "После удаления открывается старая сессия");
    Check(await lessons.Start(new CourseLessonSession { UserId = learner.Id, CourseId = practiceCourse.Id, VersionId = practiceVersion.Id, LessonId = practiceLesson.Id }, [], ct) is null,
        "Запрос со старым снимком создал сессию удалённого курса");
    await lessons.Record(practiceSession, practiceBlocks[0].Id, "open", null, ct);
    Check(!await db.CourseVersions.AnyAsync(v => v.CourseId == practiceCourse.Id, ct) &&
        !await db.CourseEnrollments.AnyAsync(e => e.CourseId == practiceCourse.Id, ct) &&
        !await db.CourseBlockActivities.AnyAsync(a => a.CourseId == practiceCourse.Id, ct) &&
        !await db.Attempts.AnyAsync(a => practiceIds.Contains(a.Id), ct) &&
        !await db.CoursePracticeRuns.AnyAsync(a => practiceIds.Contains(a.Id), ct), "После удаления остались версии или данные прохождения");
    Check(await db.Exercises.AnyAsync(e => e.Id == practiceBlocks[0].MaterialId, ct) &&
        await db.ExerciseRewards.AnyAsync(r => r.UserId == learner.Id && r.ExerciseId == practiceBlocks[0].MaterialId, ct),
        "Удаление затронуло исходный материал или уже начисленную награду");
    var session = (await runner.Start(course.Id, lesson.Id, learner.Id, guestOwner, ct))!;
    Check(session.VersionId == second.Id, "Урок не обновился до опубликованной версии");
    Check((await runner.Start(course.Id, lesson.Id, learner.Id, guestOwner, ct))!.Id == session.Id, "Повтор запуска создал сессию");
    Check(await runner.State(session.Id, other.Id, guestOwner, ct) is null, "Чужая сессия доступна");
    Check(!await runner.Advance(session.Id, Guid.NewGuid(), learner.Id, guestOwner, ct), "Зачтён чужой блок");
    Check(await runner.Advance(session.Id, block.Id, learner.Id, guestOwner, ct), "Теория не завершилась");
    Check(await runner.Advance(session.Id, block.Id, learner.Id, guestOwner, ct), "Повтор завершения не идемпотентен");
    var reviewed = JsonSerializer.SerializeToElement(await runner.State(session.Id, learner.Id, guestOwner, ct, block.Id), CourseAuthoringService.JsonOptions);
    Check(reviewed.GetProperty("viewStep").GetInt32() == 0 && reviewed.GetProperty("step").GetInt32() == 1 && reviewed.GetProperty("completed").GetBoolean(), "Повторный просмотр сбросил прогресс");
    Check((await runner.Completed(course.Id, first.Id, learner.Id, guestOwner, ct)).SetEquals([lesson.Id]), "Прогресс не сохранился");
    await using (var restored = new AdamDbContext(options))
        Check((await new EfCourseLearningRepository(restored).Session(learner.Id, session.Id, ct))?.CompletedAt != null, "Результат зависит от памяти процесса");
    var before = await db.CourseLessonSessions.CountAsync();
    var guest = (await runner.Start(course.Id, lesson.Id, null, guestOwner, ct))!;
    Check(await runner.State(guest.Id, null, Guid.NewGuid(), ct) is null, "Гостевая сессия доступна другому гостю");
    Check(await runner.Advance(guest.Id, block.Id, null, guestOwner, ct), "Гостевая теория не завершилась");
    Check(await db.CourseLessonSessions.CountAsync() == before, "Гость записал прогресс в БД");
    var following = new CourseDraftLesson(Guid.NewGuid(), "Следующий урок", [new(Guid.NewGuid(), "theory", "Теория", "Текст")]);
    var sequential = draft with { Sequential = true, Modules = [module with { Lessons = [lesson, following] }] };
    var orderedCourse = await service.Create(owner.Id, sequential, ct);
    var orderedVersion = (await service.Publish(orderedCourse.Id, owner.Id, 0, true, ct))!;
    var blocked = false;
    try { await runner.Start(orderedCourse.Id, following.Id, learner.Id, guestOwner, ct); } catch (ArgumentException) { blocked = true; }
    Check(blocked, "Прямой запрос обошёл последовательность уроков");
    var firstLesson = (await runner.Start(orderedCourse.Id, lesson.Id, learner.Id, guestOwner, ct))!;
    await runner.Advance(firstLesson.Id, block.Id, learner.Id, guestOwner, ct);
    Check(await runner.Start(orderedCourse.Id, following.Id, learner.Id, guestOwner, ct) is not null, "Следующий урок не открылся");
    Check(await runner.Start(orderedCourse.Id, lesson.Id, null, Guid.NewGuid(), ct) is not null, "Гостевой запуск не работает");
    var sessionsBeforePreview = await db.CourseLessonSessions.CountAsync();
    var previewLesson = (await runner.Start(orderedCourse.Id, lesson.Id, owner.Id, guestOwner, ct, orderedVersion))!;
    Check(await runner.State(previewLesson.Id, other.Id, guestOwner, ct) is null, "Предпросмотр доступен другому аккаунту с тем же гостевым cookie");
    Check(await runner.State(previewLesson.Id, null, guestOwner, ct) is null, "Предпросмотр доступен после выхода из аккаунта");
    Check(await runner.Discussion(previewLesson.Id, block.Id, owner.Id, guestOwner, ct) is null,
        "Предпросмотр публикации открыл настоящее обсуждение");
    Check(await runner.Discussion(firstLesson.Id, following.Blocks[0].Id, learner.Id, guestOwner, ct) is null,
        "Сессия разрешила обсуждение другого урока");
    Check(await runner.Advance(previewLesson.Id, block.Id, owner.Id, guestOwner, ct), "Предпросмотр не завершается");
    Check(await db.CourseLessonSessions.CountAsync() == sessionsBeforePreview, "Предпросмотр записал учебный прогресс");
    Check(await runner.ResumeDiscussion(previewLesson.Id, block.Id, owner.Id, guestOwner, ct) is null,
        "Предпросмотр использован для входа в обсуждение");
    var guestFirst = (await runner.Start(orderedCourse.Id, lesson.Id, null, guestOwner, ct))!;
    await runner.Advance(guestFirst.Id, block.Id, null, guestOwner, ct);
    var guestSecond = (await runner.Start(orderedCourse.Id, following.Id, null, guestOwner, ct))!;
    var refused = false;
    try { await runner.ResumeDiscussion(guestSecond.Id, following.Blocks[0].Id, other.Id, guestOwner, ct); }
    catch (ArgumentException) { refused = true; }
    Check(refused && (await lessons.Sessions(other.Id, orderedCourse.Id, ct)).Count == 0,
        "Вход из обсуждения перенёс гостевой прогресс или обошёл последовательность");
    Check(await runner.ResumeDiscussion(guestFirst.Id, block.Id, learner.Id, Guid.NewGuid(), ct) is null,
        "Чужая гостевая сессия открыла обсуждение после входа");
    Check(await lessons.Archive(orderedCourse.Id, other.Id, ct) == false, "Чужой автор архивировал курс");
    Check(await lessons.Archive(orderedCourse.Id, owner.Id, ct), "Архивирование не выполнено");
    Check(await repo.Enroll(orderedCourse.Id, other.Id, ct) is null, "Архивный курс принимает новых учеников");
    Check(await runner.Start(orderedCourse.Id, lesson.Id, null, Guid.NewGuid(), ct) is null, "Гость начал архивный курс");
    Check(await runner.Start(orderedCourse.Id, following.Id, learner.Id, guestOwner, ct) is not null, "Архив удалил доступ записанного ученика");
    Check(await runner.Discussion(firstLesson.Id, block.Id, learner.Id, guestOwner, ct) is not null,
        "Архив закрыл обсуждение записанному ученику");
    var evolving = await service.Create(owner.Id, draft, ct);
    await service.Publish(evolving.Id, owner.Id, 0, true, ct);
    var evolvingSession = (await runner.Start(evolving.Id, lesson.Id, learner.Id, guestOwner, ct))!;
    await runner.Advance(evolvingSession.Id, block.Id, learner.Id, guestOwner, ct);
    var guestEvolution = (await runner.Start(evolving.Id, lesson.Id, null, guestOwner, ct))!;
    await runner.Advance(guestEvolution.Id, block.Id, null, guestOwner, ct);
    var thread = (await runner.Discussion(evolvingSession.Id, block.Id, learner.Id, guestOwner, ct))!;
    Check(await runner.Discussion(evolvingSession.Id, block.Id, other.Id, guestOwner, ct) is null &&
        await runner.Discussion(guestEvolution.Id, block.Id, null, Guid.NewGuid(), ct) is null, "Открыто обсуждение по чужой сессии");
    Check(await discussions.Post(thread, "Вопрос про Ӕ", ct), "Ученик не может написать под теорией");
    var guestThread = (await runner.Discussion(guestEvolution.Id, block.Id, null, guestOwner, ct))!;
    var firstComment = (await discussions.Read(guestThread, null, ct)).Comments.Single();
    Check(!firstComment.Mine && firstComment.Author == "Участник" && firstComment.Text == "Вопрос про Ӕ" &&
        !await discussions.Post(guestThread, "От гостя", ct), "Права гостя или имя в обсуждении");
    var sameBlockElsewhere = (await runner.Discussion(session.Id, block.Id, learner.Id, guestOwner, ct))!;
    Check((await discussions.Read(sameBlockElsewhere, null, ct)).Comments.Length == 0 &&
        !await discussions.DeleteOwn(sameBlockElsewhere, firstComment.Id, ct), "Одинаковые ID блоков разных курсов смешали обсуждения");
    var extra = new CourseDraftBlock(Guid.NewGuid(), "theory", "Добавленный блок", "Новый текст");
    var revised = draft with { Modules = [module with { Lessons = [lesson with { Blocks = [block, extra] }] }] };
    await service.Save(evolving.Id, owner.Id, 0, revised, ct);
    var latest = (await service.Publish(evolving.Id, owner.Id, 1, true, ct))!;
    var counts = await runner.LessonBlockProgress(latest, learner.Id, guestOwner, ct);
    Check(counts[lesson.Id] == 1, "Неизменённый блок потерял зачёт после публикации");
    var refreshed = JsonSerializer.SerializeToElement(await runner.State(evolvingSession.Id, learner.Id, guestOwner, ct), CourseAuthoringService.JsonOptions);
    Check(refreshed.GetProperty("count").GetInt32() == 2 && refreshed.GetProperty("steps")[0].GetProperty("completed").GetBoolean() && !refreshed.GetProperty("steps")[1].GetProperty("completed").GetBoolean(), "Старая ссылка не обновила программу и прогресс");
    var lessonProgress = refreshed.GetProperty("lessons")[0];
    Check(lessonProgress.GetProperty("completedBlocks").GetInt32() == 1 && lessonProgress.GetProperty("totalBlocks").GetInt32() == 2,
        "Программа не показывает частичный прогресс после добавления блока");
    Check(await runner.Discussion(evolvingSession.Id, block.Id, learner.Id, guestOwner, ct) is null &&
        !await discussions.Post(thread, "Старая вкладка", ct), "Устаревшая сессия открыла обсуждение");
    var newSessionId = refreshed.GetProperty("id").GetGuid();
    var stableThread = (await runner.Discussion(newSessionId, block.Id, learner.Id, guestOwner, ct))!;
    var otherThread = (await runner.Discussion(newSessionId, extra.Id, learner.Id, guestOwner, ct))!;
    Check((await discussions.Read(stableThread, null, ct)).Comments.Single().Id == firstComment.Id &&
        (await discussions.Read(otherThread, null, ct)).Comments.Length == 0, "После публикации обсуждение потеряно или смешалось с новым блоком");
    for (var i = 0; i < 20; i++)
        db.CourseBlockComments.Add(new() { CourseId = evolving.Id, BlockId = block.Id, UserId = owner.Id, Text = $"Ответ {i}" });
    await db.SaveChangesAsync(ct);
    var page = await discussions.Read(stableThread, null, ct);
    var older = await discussions.Read(stableThread, page.Comments[^1].Id, ct);
    Check(page.HasMore && page.Comments.Length == 20 && page.Comments.All(c => c.CourseAuthor && !c.Mine) &&
        !older.HasMore && older.Comments.Single().Id == firstComment.Id, "Страницы обсуждения пропустили или повторили сообщения");
    Check(await discussions.Post(stableThread, "Ответ ученика", ct, page.Comments[0].Id) &&
        !await discussions.Post(otherThread, "Не тот блок", ct, page.Comments[0].Id), "Ответ вышел за пределы обсуждения");
    var reply = (await discussions.Read(stableThread, null, ct, page.Comments[0].Id)).Comments.Single();
    Check(reply.ParentId == page.Comments[0].Id && reply.Mine &&
        !await discussions.Post(stableThread, "Глубокая вложенность", ct, reply.Id) &&
        (await discussions.Read(otherThread, null, ct, page.Comments[0].Id)).Comments.Length == 0,
        "Ответы смешались с другой веткой или получили лишний уровень");
    var teacherSession = (await runner.Start(evolving.Id, lesson.Id, owner.Id, guestOwner, ct))!;
    var teacherThread = (await runner.Discussion(teacherSession.Id, block.Id, owner.Id, guestOwner, ct))!;
    var pinned = await discussions.Read(stableThread, null, ct, focusId: firstComment.Id);
    var pinnedTail = await discussions.Read(stableThread, pinned.Comments[^1].Id, ct, focusId: firstComment.Id);
    Check(pinned.Comments[0].Id == firstComment.Id && pinned.Comments.Concat(pinnedTail.Comments).DistinctBy(x => x.Id).Count() == 21
        && pinnedTail.Comments.Length == 1, "Переход из уведомления повторяет сообщение или теряет страницу");
    Check(await notifications.Find(owner.Id, reply.Id, ct) is { Reply.Unread: true } &&
        await notifications.Find(learner.Id, reply.Id, ct) is null, "Ответ не доставлен владельцу родительского сообщения");
    Check(await notifications.Mark(owner.Id, reply.Id, ct) && await notifications.Mark(owner.Id, reply.Id, ct) &&
        await notifications.Find(owner.Id, reply.Id, ct) is { Reply.Unread: false }, "Отметка не сохранилась или не идемпотентна");
    Check(await discussions.Post(teacherThread, "Отвечаю себе", ct, page.Comments[1].Id) &&
        await notifications.Unread(owner.Id, ct) == 0, "Пришло уведомление о собственном ответе");
    Check(!await discussions.DeleteOwn(teacherThread, reply.Id, ct) &&
        await discussions.DeleteOwn(teacherThread, page.Comments[0].Id, ct) &&
        (await discussions.Read(stableThread, null, ct)).Comments.Any(c => c.Id == reply.Id && c.ParentId == null),
        "Удаление родителя уничтожило чужой ответ");
    Check(await notifications.Find(owner.Id, reply.Id, ct) is null, "Удалённый вопрос остался в ленте");
    for (var n = 0; n < 21; n++)
        await discussions.Post(teacherThread, $"Ответ преподавателя {n}", ct, firstComment.Id);
    var unreadPage = await notifications.Page(learner.Id, true, null, ct);
    var unreadTail = await notifications.Page(learner.Id, true, unreadPage.Next, ct);
    Check(unreadPage.Items.Length == 20 && unreadPage.Unread == 21 && unreadTail.Items.Length == 1 &&
        unreadPage.Items.All(i => i.Reply.Id != unreadTail.Items.Single().Reply.Id), "Курсор уведомлений пропустил или повторил ответ");
    var latestReplyId = unreadPage.Items[0].Reply.Id;
    await discussions.Post(teacherThread, "Ответ во время чтения", ct, firstComment.Id);
    await notifications.MarkAll(learner.Id, latestReplyId, ct);
    Check(await notifications.Unread(learner.Id, ct) == 1, "Массовая отметка скрыла новый ответ");
    var newest = (await notifications.Page(learner.Id, true, null, ct)).Items.Single().Reply.Id;
    Check(await discussions.DeleteOwn(teacherThread, newest, ct) && await notifications.Find(learner.Id, newest, ct) is null &&
        await notifications.Unread(learner.Id, ct) == 0, "Удалённый ответ остался в счётчике");
    Check(!await discussions.DeleteOwn(stableThread, page.Comments[0].Id, ct) &&
        await discussions.DeleteOwn(stableThread, firstComment.Id, ct), "Участник может удалить только своё сообщение");
    var refreshedGuest = JsonSerializer.SerializeToElement(await runner.State(guestEvolution.Id, null, guestOwner, ct), CourseAuthoringService.JsonOptions);
    Check(refreshedGuest.GetProperty("count").GetInt32() == 2 && refreshedGuest.GetProperty("steps")[0].GetProperty("completed").GetBoolean(), "Гостевая программа не обновилась");
    var altered = revised with { Modules = [module with { Lessons = [lesson with { Blocks = [block with { Text = "Изменённый текст" }, extra] }] }] };
    await service.Save(evolving.Id, owner.Id, 1, altered, ct);
    var alteredVersion = (await service.Publish(evolving.Id, owner.Id, 2, true, ct))!;
    Check((await runner.LessonBlockProgress(alteredVersion, learner.Id, guestOwner, ct))[lesson.Id] == 0, "Изменённый блок сохранил зачёт");
    Check(await runner.State(evolvingSession.Id, other.Id, guestOwner, ct) is null, "Обновление открыло чужую попытку");
    var batchCourse = await practiceAuthor.Create(owner.Id, draft, ct);
    var initialVersion = await practiceAuthor.Publish(batchCourse.Id, owner.Id, 0, true, ct);
    var batch = CoursePhraseBatch.Prepare(batchCourse, lesson.Id, phraseLines);
    var exerciseCount = await db.Exercises.CountAsync(ct);
    async Task<bool> WriteBatch(Guid user, CoursePhraseBatch plan)
    {
        await using var separate = new AdamDbContext(options);
        return await new EfCourseRepository(separate).SavePhraseBatch(batchCourse.Id, user, 0,
            JsonSerializer.Serialize(plan.Draft, CourseAuthoringService.JsonOptions), plan.Materials, ct);
    }
    Check(!await WriteBatch(other.Id, batch), "Другой автор добавил задания в чужой курс");
    // Принудительный сбой вставки после изменения черновика должен откатить всю транзакцию.
    var broken = CoursePhraseBatch.Prepare(batchCourse, lesson.Id, phraseLines);
    broken.Materials[1].Id = audioExercise.Id;
    try { await WriteBatch(owner.Id, broken); Check(false, "Дубликат ID не вызвал ошибку при записи"); }
    catch (DbUpdateException e) when (e.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation }) { }
    var unchangedBatch = await repo.Owned(batchCourse.Id, owner.Id, ct);
    Check(unchangedBatch?.DraftStamp == 0 && unchangedBatch.DraftJson == batchCourse.DraftJson &&
        await db.Exercises.CountAsync(ct) == exerciseCount, "После сбоя остался частично сохранённый пакет");

    var concurrentBatch = CoursePhraseBatch.Prepare(batchCourse, lesson.Id, phraseLines);
    var writes = await Task.WhenAll(WriteBatch(owner.Id, batch), WriteBatch(owner.Id, concurrentBatch));
    Check(writes.Count(success => success) == 1 && await db.Exercises.CountAsync(ct) == exerciseCount + 2,
        "Два одновременных подтверждения создали дубликаты");
    var savedBatch = (await repo.Owned(batchCourse.Id, owner.Id, ct))!;
    var batchBlocks = JsonSerializer.Deserialize<CourseDraft>(savedBatch.DraftJson, CourseAuthoringService.JsonOptions)!
        .Modules[0].Lessons[0].Blocks;
    Check(savedBatch.DraftStamp == 1 && savedBatch.PublishedVersionId == initialVersion!.Id &&
        batchBlocks.Length == 3 && batchBlocks[0].Id == block.Id && batchBlocks[1].MaterialId != batchBlocks[2].MaterialId,
        "Массовое добавление изменило опубликованную версию, заменило исходный блок или объединило фразы");
    foreach (var added in batchBlocks.Skip(1))
    {
        var materialId = added.MaterialId!.Value;
        Check(added.Kind == "translation" && await materialAccess.Access(added.Kind, materialId, ct)
            is { InCatalog: false, Shared: false } access && access.OwnerId == owner.Id &&
            await materialAccess.Exercise(other.Id, added.Kind, materialId, ct) is null &&
            await new EfCatalogRepository(db).Exercise(materialId, ct: ct) is null,
            "Упражнение из списка доступно посторонним");
        Check((await materialEditor.History(added.Kind, materialId, ct)) is [{ Version: 1, Published: true }],
            "Упражнение из списка не получило первую редакцию");
    }
    var batchVersion = (await practiceAuthor.Publish(batchCourse.Id, owner.Id, savedBatch.DraftStamp, true, ct))!;
    Check(CourseLearningService.Read(batchVersion).Modules[0].Lessons[0].Blocks.Skip(1)
        .Select(b => b.PublishedExercise?.OssetianAnswer).SequenceEqual(parsedPhrases.Select(p => p.OssetianAnswer)),
        "В опубликованном уроке изменились задания или их порядок");

    await CourseReviewChecks.Run(options, draft, Check);
    if (args.Contains("--browser"))
    {
        // Copy only a confirmed, already published phrase into our isolated fixture.
        await using var originalDb = new AdamDbContext(new DbContextOptionsBuilder<AdamDbContext>().UseNpgsql(connection).Options);
        var phrase = await originalDb.Exercises.AsNoTracking().FirstOrDefaultAsync(x => x.Kind == "translation" && x.Published && !x.Archived);
        if (phrase is null)
        {
            using var seeds = JsonDocument.Parse(await File.ReadAllTextAsync("IronLanguage.Web/Data/exercises/exercises.json"));
            var seed = seeds.RootElement[0];
            var tokens = seed.GetProperty("tokens").EnumerateArray().Select(x => x.GetString()!).ToArray();
            phrase = new Exercise { Kind = "translation", Published = true, RussianPrompt = seed.GetProperty("russianPrompt").GetString()!,
                TokensJson = JsonSerializer.Serialize(tokens), OssetianAnswer = string.Join(' ', tokens) };
        }
        phrase.Id = Guid.NewGuid(); phrase.WordIdsJson = "[]"; db.Exercises.Add(phrase);
        db.CourseMaterialAccesses.Add(new CourseMaterialAccess { Kind = phrase.Kind, MaterialId = phrase.Id, OwnerId = owner.Id });
        var password = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));
        var browserAdmin = new UserAccount { Email = "admin@example.invalid" };
        db.Users.Add(browserAdmin);
        foreach (var u in new[] { owner, other, learner, browserAdmin })
        {
            u.UserName = u.Email; u.NormalizedEmail = u.Email!.ToUpperInvariant(); u.NormalizedUserName = u.NormalizedEmail;
            u.PasswordHash = new PasswordHasher<UserAccount>().HashPassword(u, password); u.PublicName = "Проверка курсов";
        }
        owner.PublicName = "Зарина";
        learner.PublicName = "Сослан";
        var linkedSense = new DictionarySense
        {
            SourceRow = 345678, SourceColumn = 4, Ossetian = "дзурын",
            Russian = "говорить", RussianHeadword = "говорить"
        };
        db.DictionaryForms.Add(new DictionaryForm { Sense = linkedSense, SearchKey = "дзурын" });
        var role = await db.Roles.FirstAsync(x => x.Name == "Editor");
        db.UserRoles.Add(new IdentityUserRole<Guid> { UserId = owner.Id, RoleId = role.Id });
        db.UserRoles.Add(new IdentityUserRole<Guid> { UserId = other.Id, RoleId = role.Id });
        var adminRole = await db.Roles.FirstAsync(x => x.Name == "Admin");
        db.UserRoles.Add(new IdentityUserRole<Guid> { UserId = browserAdmin.Id, RoleId = adminRole.Id });
        await db.SaveChangesAsync();
        Check((await new DictionaryService(db).UnambiguousSenses(["ДЗУРЫН"], ct)).SequenceEqual([linkedSense.Id]),
            "Словарь чтения не нашёл однозначную осетинскую форму");
        var archiveBrowserBook = new Book { Title = "Книга для проверки кнопки удаления", Published = true, Archived = true };
        db.Books.Add(archiveBrowserBook);
        db.WordReviewMasteries.Add(new WordReviewMastery
        {
            UserId = owner.Id, WordId = Guid.NewGuid(), Day = DateOnly.FromDateTime(DateTime.UtcNow).AddDays(-3)
        });
        await db.SaveChangesAsync(ct);
        var previewMatching = await materialEditor.Create("matching", JsonSerializer.Serialize(
            new MatchingMaterial("Дом", [new("Дом", "хӕдзар"), new("Кровать", "хуыссӕн")], ["дуар"], []),
            CourseAuthoringService.JsonOptions), ct, owner.Id);
        var previewDialogue = await materialEditor.Create("dialogue",
            JsonSerializer.Serialize(kinds.Single(test => test.Kind == "dialogue").Payload, CourseAuthoringService.JsonOptions), ct, owner.Id);
        var previewGrouping = await materialEditor.Create("grouping",
            JsonSerializer.Serialize(groupingPayload with { Illustrations = gallery }, CourseAuthoringService.JsonOptions), ct, owner.Id);
        var legacySettings = await repo.Create(owner.Id, JsonSerializer.Serialize(draft with
        {
            Title = "Осетинский с нуля", Description = "", Level = "Старый уровень",
            Outcomes = "Поздороваться и представиться."
        }, CourseAuthoringService.JsonOptions), ct);
        var browserPracticeCourse = await practiceAuthor.Create(owner.Id, draft with
        {
            Title = "Проверка общих проигрывателей",
            Modules = [module with { Lessons = [practiceLesson] }]
        }, ct);
        Check(await practiceAuthor.Publish(browserPracticeCourse.Id, owner.Id, 0, true, ct) is not null,
            "Тестовый курс для браузера не опубликован");
        var webRoot = Path.GetFullPath("IronLanguage.Web");
        var playable = new Exercise
        {
            Kind = "listening", Published = true, RussianPrompt = "Проверка записи",
            AudioPath = $"/media/{Guid.NewGuid():N}.wav", OptionsJson = audioExercise.OptionsJson, CorrectOption = audioExercise.CorrectOption
        };
        db.Exercises.Add(playable);
        db.CourseMaterialAccesses.Add(new CourseMaterialAccess { Kind = playable.Kind, MaterialId = playable.Id, OwnerId = owner.Id });
        await db.SaveChangesAsync(ct);
        var mediaFolder = Path.Combine(webRoot, "wwwroot", "media");
        Directory.CreateDirectory(mediaFolder);
        var audioFile = Path.Combine(mediaFolder, Path.GetFileName(playable.AudioPath));
        using (var writer = new BinaryWriter(new FileStream(audioFile, FileMode.CreateNew)))
        {
            browserAudioFile = audioFile;
            // A tenth of a second of silent, mono PCM at 8 kHz.
            writer.Write("RIFF"u8); writer.Write(1636); writer.Write("WAVEfmt "u8); writer.Write(16);
            writer.Write((short)1); writer.Write((short)1); writer.Write(8000); writer.Write(16000);
            writer.Write((short)2); writer.Write((short)16); writer.Write("data"u8); writer.Write(1600);
            writer.Write(new byte[1600]);
        }
        // The existing audio is private. Give these published examples a separate synthetic recording.
        var publicRecording = Path.Combine(mediaFolder, $"{Guid.NewGuid():N}.wav");
        File.Copy(browserAudioFile, publicRecording);
        dialectAudioFile = publicRecording;
        var dialogueTemplate = (DialogueMaterial)kinds.Single(x => x.Kind == "dialogue").Payload;
        foreach (var (kind, code, title) in new[]
        {
            ("listening", "Dval", "Первая буква"), ("listening", "Dval", "Повторите звук"),
            ("listening", "Kudar", "Выберите букву"),
            ("dialogue", "Kudar", "Учебный диалог"), ("dialogue", "Dval", "Короткий диалог")
        })
        {
            object material = kind == "listening"
                ? new ListeningMaterial(title, ["А", "Ӕ"], 1, "Скрытая расшифровка", "", "/media/" + Path.GetFileName(publicRecording))
                : dialogueTemplate with { Title = title, Dialect = code };
            var id = await materialEditor.Create(kind, JsonSerializer.Serialize(material, CourseAuthoringService.JsonOptions), ct, owner.Id, code);
            Check(await materialEditor.PublishDraft(kind, id, owner.Id, ct), "Не опубликовано задание для проверки фильтра: " + kind);
        }

        // Author text deliberately matches translated interface keys.
        var feedback = new ListeningMaterial("Проверка подписи", ["Чтение", "Книга", "Игры"], 2,
            "Слово", "ПЕРЕВОД", "/media/" + Path.GetFileName(publicRecording));
        var feedbackId = await materialEditor.Create("listening", JsonSerializer.Serialize(feedback, CourseAuthoringService.JsonOptions), ct, owner.Id);
        Check(await materialEditor.PublishDraft("listening", feedbackId, owner.Id, ct), "Не опубликовано задание для проверки языка");
        var listener = new System.Net.Sockets.TcpListener(System.Net.IPAddress.Loopback, 0); listener.Start();
        var port = ((System.Net.IPEndPoint)listener.LocalEndpoint).Port; listener.Stop();
        var url = $"http://127.0.0.1:{port}";
        var start = new ProcessStartInfo("dotnet") { WorkingDirectory = webRoot, UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true };
        var configuration = typeof(CourseAuthoringService).Assembly
            .GetCustomAttributes(typeof(System.Reflection.AssemblyConfigurationAttribute), false)
            .OfType<System.Reflection.AssemblyConfigurationAttribute>().Single().Configuration;
        start.ArgumentList.Add(Path.Combine(webRoot, "bin", configuration, "net10.0", "IronLanguage.Web.dll"));
        await VideoProbeChecks.Run(webRoot, start.ArgumentList[0], Check);
        start.Environment["ConnectionStrings__Adam"] = isolated; start.Environment["ASPNETCORE_URLS"] = url; start.Environment["ASPNETCORE_ENVIRONMENT"] = "Development";
        // This fixture already migrated its own schema. Do not inherit a developer's approval for another Search Path.
        start.Environment["Database__AutoMigrate"] = "false";
        start.Environment["DataProtection__KeysDirectory"] = Path.GetFullPath(".run-local/course-v2-checks/keys");
        browserTheoryMedia = Directory.CreateTempSubdirectory("adam-course-theory-");
        start.Environment["CourseTheoryMedia__Root"] = browserTheoryMedia.FullName;
        // A pre-validation draft and revision can both still reference an old, video-only clip.
        using var clips = JsonDocument.Parse(await File.ReadAllTextAsync("tests/video-clips.json", ct));
        var ownerMedia = browserTheoryMedia.CreateSubdirectory(owner.Id.ToString("N"));
        foreach (var image in gallery)
        {
            var sourceImage = Path.Combine(webRoot, "wwwroot", "images", "home-hero", image == gallery[0] ? "green-light-440.webp" : "blue-dark-440.webp");
            File.Copy(sourceImage, Path.Combine(ownerMedia.FullName, image.File));
        }
        await File.WriteAllBytesAsync(Path.Combine(ownerMedia.FullName, clipFile), clips.RootElement.GetProperty("videoOnlyWebm").GetBytesFromBase64(), ct);
        var silentJson = JsonSerializer.Serialize(puzzle with { RussianPrompt = "Запись без звука" }, CourseAuthoringService.JsonOptions);
        var silentDraft = await materialEditor.Create("video", silentJson, ct, owner.Id);
        var silentPublished = await materialEditor.Create("video", silentJson, ct, owner.Id);
        Check(await materialEditor.PublishDraft("video", silentPublished, owner.Id, ct), "Не создана старая версия видеопазла");
        var silentRevision = await materialEditor.StartRevision("video", silentPublished, owner.Id, ct);
        site = Process.Start(start)!; site.OutputDataReceived += (_, _) => { }; site.ErrorDataReceived += (_, _) => { }; site.BeginOutputReadLine(); site.BeginErrorReadLine();
        using var http = new HttpClient(); var ready = false;
        for (var i = 0; i < 80; i++) { if (site.HasExited) throw new Exception("Тестовый сайт остановился"); try { ready = (await http.GetAsync(url + "/account/login")).IsSuccessStatusCode; if (ready) break; } catch (HttpRequestException) { } await Task.Delay(250); }
        Check(ready, "Тестовый сайт не запустился");
        await db.Database.ExecuteSqlRawAsync("ALTER TABLE \"Groupings\" RENAME TO \"Groupings_CountTest\"", ct);
        try
        {
            var fallback = System.Net.WebUtility.HtmlDecode(await http.GetStringAsync(url + "/exercises", ct));
            Check(fallback.Split("Количество заданий недоступно").Length == 11 && fallback.Contains("href=\"/grouping\"") && fallback.Contains("href=\"/video-puzzles\""),
                "Сбой подсчёта скрыл ссылки или показал ложные нули");
        }
        finally
        {
            await db.Database.ExecuteSqlRawAsync("ALTER TABLE \"Groupings_CountTest\" RENAME TO \"Groupings\"", ct);
        }
        var browser = new ProcessStartInfo("node") { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true };
        browser.ArgumentList.Add("tests/courses-v2-browser.cjs"); browser.Environment["ADAM_TEST_URL"] = url;
        browser.Environment["ADAM_COURSE_FIXTURE"] = JsonSerializer.Serialize(new { owner = owner.Email, learner = learner.Email, other = other.Email, password, phraseId = phrase.Id, tokens = LearningService.ParseTokens(phrase.TokensJson), expected = phrase.OssetianAnswer,
            legacySettingsId = legacySettings.Id,
            practiceCourseId = browserPracticeCourse.Id, practiceLessonId = practiceLesson.Id, choiceBlockId = practiceBlocks.Single(x => x.Kind == "choice").Id, previewMatchingId = previewMatching, previewDialogueId = previewDialogue, previewGroupingId = previewGrouping, archiveBookId = archiveBrowserBook.Id,
            silentDraft, silentPublished, silentRevision, clipFile,
            admin = browserAdmin.Email, phraseTitle = phrase.RussianPrompt, missingAudioId = audioExercise.Id, playableAudioId = playable.Id, audioPath = playable.AudioPath });
        using var process = Process.Start(browser)!;
        var output = process.StandardOutput.ReadToEndAsync(); var error = process.StandardError.ReadToEndAsync();
        await process.WaitForExitAsync(); Console.Write(await output); Console.Error.Write(await error); Check(process.ExitCode == 0, "Браузерная проверка не прошла");
        Check((await materialEditor.Material("video", silentDraft, ct)) is { Published: false } &&
            (await materialEditor.Material("video", silentPublished, ct)) is { Published: true, Version: 1 } &&
            (await materialEditor.Revision(silentRevision!.Value, ct)) is { Published: false },
            "Заблокированная публикация изменила черновик или старую версию видеопазла");
        Check(await db.Words.AnyAsync(word => !word.Published && word.Ossetian == "ЧИНЫГ" && word.Russian == "книга", ct),
            "Новое слово должно храниться в авторском регистре");
    }
    // Keep these additional materials out of the browser fixtures.
    var listeningPayload = new ListeningMaterial("Вопрос", ["А", "Б", "В", "Г"], 0, "Текст", "", "/media/test.mp3");
    foreach (var (kind, payload) in kinds.Append(("listening", (object)listeningPayload)))
    {
        var tagged = payload is DialogueMaterial dialogue ? dialogue with { Dialect = "Dval" } : payload;
        var json = JsonSerializer.Serialize(tagged, CourseAuthoringService.JsonOptions);
        var id = await materialEditor.Create(kind, json, ct, owner.Id, "Dval");
        Check(await materialEditor.UpdateDraft(kind, id, json, ct) && await materialEditor.PublishDraft(kind, id, owner.Id, ct),
            "Старая форма не смогла сохранить задание: " + kind);
        var result = await materialAccess.Search(owner.Id, kind, id.ToString(), true, 1, ct, "Dval");
        Check(result.Items.SingleOrDefault()?.Dialect == "Dval" &&
            (await materialAccess.Selected(owner.Id, [id], ct)).Single().Dialect == "Dval", "Потерян вариант для курса: " + kind);
        Check((await materialAccess.Search(owner.Id, kind, id.ToString(), true, 1, ct, "none")).Items.Length == 0,
            "Размеченное задание попало в «Не указан»: " + kind);
        var copyId = (await materialEditor.StartRevision(kind, id, owner.Id, ct))!.Value;
        Check(await materialEditor.UpdateRevision(copyId, json, ct)
            && ExerciseDialects.ForRevision((await materialEditor.Revision(copyId, ct))!) == "Dval"
            && ExerciseDialects.ForRevision((await materialEditor.History(kind, id, ct)).Single()) == "Dval",
            "Новая версия или история потеряла вариант: " + kind);
    }
    Console.WriteLine($"Проверок пройдено: {count}. Изолированная схема будет удалена.");
}
finally
{
    if (site is { HasExited: false }) { site.Kill(entireProcessTree: true); await site.WaitForExitAsync(); }
    if (browserAudioFile is not null) File.Delete(browserAudioFile);
    if (dialectAudioFile is not null) File.Delete(dialectAudioFile);
    if (browserTheoryMedia is not null)
    {
        foreach (var folder in browserTheoryMedia.EnumerateDirectories())
        {
            foreach (var file in folder.EnumerateFiles()) file.Delete();
            folder.Delete();
        }
        browserTheoryMedia.Delete();
    }
    NpgsqlConnection.ClearAllPools();
    await using var cleanup = new NpgsqlCommand($"DROP SCHEMA \"{schema}\" CASCADE", control);
    await cleanup.ExecuteNonQueryAsync();
}
