using System.Text.Json;
using IronLanguage.Db;

namespace IronLanguage.Web.Services;

public sealed record CoursePhraseBatch(CourseDraft Draft, CourseDraftBlock[] Blocks, (Guid Id, ExerciseMaterial Phrase)[] Materials)
{
    public static ExerciseMaterial[] Parse(string? text)
    {
        var phrases = new List<ExerciseMaterial>();
        var errors = new List<string>();
        using var reader = new StringReader(text ?? "");
        var number = 0;
        while (reader.ReadLine() is { } line)
        {
            number++;
            if (string.IsNullOrWhiteSpace(line)) continue;
            if (phrases.Count + errors.Count >= 30)
                throw new ArgumentException("За один раз можно добавить до 30 фраз.");

            var parts = line.Split(['|', '\t'], 3, StringSplitOptions.TrimEntries);
            if (parts.Length != 2 || parts.Any(string.IsNullOrEmpty) || line.Contains('\0'))
            {
                errors.Add($"Строка {number}: нужны фраза и перевод через «|» или табуляцию.");
                continue;
            }
            var tokens = OssetianText.FixAe(parts[0]).Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
            if (tokens.Length is < 2 or > 30 || tokens.Any(token => token.Length > 80))
            {
                errors.Add($"Строка {number}: укажите от 2 до 30 слов, до 80 символов в каждом.");
                continue;
            }
            if (parts[1].Length > 150)
            {
                errors.Add($"Строка {number}: сократите перевод до 150 символов.");
                continue;
            }
            phrases.Add(new("translation", parts[1], string.Join(' ', tokens), tokens, [], "", [], null));
        }
        if (errors.Count > 0) throw new ArgumentException(string.Join('\n', errors));
        if (phrases.Count == 0) throw new ArgumentException("Вставьте хотя бы одну фразу с переводом.");
        return phrases.ToArray();
    }

    public static CoursePhraseBatch Prepare(Course course, Guid lessonId, string? text)
    {
        var draft = JsonSerializer.Deserialize<CourseDraft>(course.DraftJson, CourseAuthoringService.JsonOptions)!;
        var lesson = draft.Modules.SelectMany(m => m.Lessons).SingleOrDefault(l => l.Id == lessonId);
        if (lesson is null || lesson.LibraryVersionId is not null)
            throw new ArgumentException("Выберите редактируемый урок курса.");

        var phrases = Parse(text);
        if (lesson.Blocks.Length + phrases.Length > 100)
            throw new ArgumentException($"В уроке может быть до 100 блоков. Свободных мест: {100 - lesson.Blocks.Length}.");

        var materials = phrases.Select(phrase => (Id: Guid.NewGuid(), Phrase: phrase)).ToArray();
        var blocks = materials.Select(item => new CourseDraftBlock(Guid.NewGuid(), "translation", "Собери фразу", "")
            { MaterialId = item.Id }).ToArray();
        var updated = draft with { Modules = draft.Modules.Select(m => m with {
            Lessons = m.Lessons.Select(l => l.Id == lessonId ? l with { Blocks = [.. l.Blocks, .. blocks] } : l).ToArray()
        }).ToArray() };
        CourseAuthoringService.Validate(updated, false);
        return new(updated, blocks, materials);
    }
}
