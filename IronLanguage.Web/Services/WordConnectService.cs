using System.Collections.Concurrent;
using System.Text.Json;
using IronLanguage.Db;

namespace IronLanguage.Web.Services;

public sealed record CircleWord(string Word, string Translation, int Row, int Col, string Direction, int SourceRow, int SourceColumn)
{
    public (int Row, int Col) Cell(int index) => Direction == "down" ? (Row + index, Col) : (Row, Col + index);
}

public sealed record CircleLevel(int Id, string Letters, CircleWord[] Words, int Version = 1);

public sealed class WordConnectCatalog
{
    private sealed record Pack(CircleLevel[] Levels);
    private readonly Dictionary<(int, int), CircleLevel> levels;
    public CircleLevel[] Current { get; }

    public WordConnectCatalog(IWebHostEnvironment environment)
    {
        var path = Path.Combine(environment.ContentRootPath, "Data", "word-connect", "levels.json");
        var pack = JsonSerializer.Deserialize<Pack>(File.ReadAllText(path), new JsonSerializerOptions(JsonSerializerDefaults.Web))
            ?? throw new InvalidOperationException("Не удалось прочитать уровни «Словесного круга».");
        levels = pack.Levels.ToDictionary(l => (l.Id, l.Version));
        if (levels.Values.Any(l => l.Id <= 0 || l.Version <= 0))
            throw new InvalidOperationException("Номер и версия уровня должны быть положительными.");
        Current = pack.Levels.GroupBy(l => l.Id).Select(g => g.MaxBy(l => l.Version)!).OrderBy(l => l.Id).ToArray();
    }

    public CircleLevel? Find(int id, int version) => levels.GetValueOrDefault((id, version));
}

public sealed class WordConnectService(WordConnectCatalog catalog, ICrosswordRepository repository, GuestLearningStore guests)
{
    // В общем хранилище решённых кроссвордов положительные ID заняты классическими сетками.
    // Для круга используем -Id уровня. Номер слова — его позиция в неизменяемой версии, начиная с 1.
    private sealed class GuestProgress : ConcurrentDictionary<(int Level, int Version, int Word), byte> { }

    private async Task<HashSet<(int Level, int Version, int Word)>> Solved(Guid? user, Guid guest, CancellationToken ct)
    {
        if (user is Guid uid)
            return (await repository.Solved(uid, ct)).Where(s => s.LevelId < 0)
                .Select(s => (-s.LevelId, s.Version, s.WordId)).ToHashSet();
        return guests.Find<GuestProgress>(guest, Guid.Empty)?.Value.Keys.ToHashSet() ?? [];
    }

    public async Task<Dictionary<int, VocabularyTopicSourceWord>?> FoundVocabulary(Guid userId, int id, int version, CancellationToken ct)
    {
        if (catalog.Find(id, version) is not { } level) return null;
        var solved = await Solved(userId, Guid.Empty, ct);
        var result = new Dictionary<int, VocabularyTopicSourceWord>();
        for (var index = 0; index < level.Words.Length; index++)
        {
            if (!solved.Contains((id, version, index + 1))) continue;
            var word = level.Words[index];
            result[index + 1] = new(DictionaryService.Key(word.Word), word.Translation, word.SourceRow, word.SourceColumn);
        }
        return result;
    }

    public async Task<object[]> Levels(Guid? user, Guid guest, CancellationToken ct)
    {
        var solved = await Solved(user, guest, ct);
        return catalog.Current.Select(level => (object)new
        {
            level.Id, level.Version, level.Letters,
            words = level.Words.Select((word, index) =>
            {
                var found = solved.Contains((level.Id, level.Version, index + 1));
                return new { word.Row, word.Col, down = word.Direction == "down", length = word.Word.Length,
                    answer = found ? word.Word : null, translation = found ? word.Translation : null };
            })
        }).ToArray();
    }

    public async Task<object?> Check(Guid? user, Guid guest, int id, int version, int[] tiles, CancellationToken ct)
    {
        if (catalog.Find(id, version) is not { } level) return null;
        if (tiles.Length < 2 || tiles.Length > level.Letters.Length || tiles.Distinct().Count() != tiles.Length ||
            tiles.Any(t => t < 0 || t >= level.Letters.Length))
            throw new ArgumentException("Каждую букву круга можно выбрать только один раз.");

        var answer = new string(tiles.Select(t => level.Letters[t]).ToArray());
        var index = Array.FindIndex(level.Words, w => w.Word == answer);
        if (index < 0) return new { found = false };

        if (user is Guid uid)
            await repository.Save(uid, -id, version, [index + 1], ct);
        else
            guests.GetOrAdd(guest, Guid.Empty, () => new GuestProgress()).Value.TryAdd((id, version, index + 1), 0);
        return new { found = true, index, answer, level.Words[index].Translation };
    }

    public async Task<object?> Hint(Guid? user, Guid guest, int id, int version, CancellationToken ct)
    {
        if (catalog.Find(id, version) is not { } level) return null;
        var solved = await Solved(user, guest, ct);
        var known = level.Words.Where((_, i) => solved.Contains((id, version, i + 1)))
            .SelectMany(w => Enumerable.Range(0, w.Word.Length).Select(w.Cell)).ToHashSet();
        foreach (var word in level.Words)
        {
            for (var i = 0; i < word.Word.Length; i++)
            {
                var cell = word.Cell(i);
                if (!known.Contains(cell))
                    return new { cell.Row, cell.Col, letter = word.Word[i], word.Translation };
            }
        }
        return new { };
    }
}
