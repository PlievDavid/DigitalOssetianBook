using System.Text.Json;
using System.Text;
using System.Security.Cryptography;
using IronLanguage.Db;

namespace IronLanguage.Web.Services;

public sealed record VocabularyTopicSourceWord(string Answer, string Clue, int SourceRow, int SourceColumn)
{
    public Guid Key => new(SHA256.HashData(Encoding.UTF8.GetBytes($"adam-curated-word:{SourceRow}:{SourceColumn}"))[..16]);
}
public sealed record VocabularyTopicSource(int Id, int Version, string Title, VocabularyTopicSourceWord[] Words);
public sealed record VocabularyTopicWord(Guid SenseId, string Ossetian, string Russian, bool Saved);
public sealed record VocabularyTopicView(int Id, string Title, VocabularyTopicWord[] Words);

// Keep the original themes and their word IDs, with extra cards curated for the vocabulary.
public sealed class VocabularyTopicCatalog
{
    public VocabularyTopicSource[] Topics { get; }
    public VocabularyTopicCatalog(IWebHostEnvironment environment)
    {
        var data = Path.Combine(environment.ContentRootPath, "Data");
        var json = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        var sources = JsonSerializer.Deserialize<VocabularyTopicSource[]>(File.ReadAllText(Path.Combine(data, "crosswords", "levels.json")), json) ?? [];
        var additions = JsonSerializer.Deserialize<Dictionary<int, VocabularyTopicSourceWord[]>>(
            File.ReadAllText(Path.Combine(data, "vocabulary", "topic-additions.json")), json) ?? [];

        Topics = sources.GroupBy(x => x.Id).Select(x => x.MaxBy(t => t.Version)!).OrderBy(x => x.Id)
            .Select(topic => topic with
            {
                Words = topic.Words.Concat(additions.GetValueOrDefault(topic.Id) ?? []).DistinctBy(word => word.Key).ToArray()
            }).ToArray();
    }
}

public sealed class VocabularyTopicService(VocabularyTopicCatalog catalog, IWordReviewRepository repository, TimeProvider clock)
{
    public async Task<VocabularyTopicView[]> Topics(Guid? userId, CancellationToken ct)
    {
        var saved = userId is Guid owner ? await SavedKeys(owner, catalog.Topics.SelectMany(t => t.Words).ToArray(), ct) : [];
        return catalog.Topics.Select(topic => new VocabularyTopicView(topic.Id, topic.Title,
            topic.Words.Select(word => new VocabularyTopicWord(word.Key, word.Answer, word.Clue, saved.Contains(word.Key))).ToArray()))
            .Where(x => x.Words.Length > 0).ToArray();
    }

    // Темы и «Словесный круг» используют одну пару из CSV. До импорта словаря
    // она узнаётся по ключу строки и столбца, после импорта также по значению.
    internal async Task<HashSet<Guid>> SavedKeys(Guid userId, VocabularyTopicSourceWord[] selection, CancellationToken ct)
    {
        if (selection.Length == 0) return [];
        var senses = await repository.TopicSenses(selection.Select(w => w.SourceRow).Distinct().ToArray(), ct);
        var references = await repository.SavedTopicWords(userId, selection.Select(w => w.Key).ToArray(),
            senses.Select(s => s.Id).ToArray(), ct);
        var saved = references.Select(x => x.SenseId).ToHashSet();
        var savedWords = references.Select(x => x.WordId).ToHashSet();
        return selection.Where(word => savedWords.Contains(word.Key) ||
            FindSense(senses, word) is { } sense && saved.Contains(sense.Id)).Select(word => word.Key).ToHashSet();
    }

    private static DictionarySense? FindSense(DictionarySense[] senses, VocabularyTopicSourceWord word) =>
        senses.FirstOrDefault(s => s.SourceRow == word.SourceRow && s.SourceColumn == word.SourceColumn &&
            DictionaryService.Key(s.Ossetian) == DictionaryService.Key(word.Answer));

    public async Task<int> Add(Guid userId, int topicId, Guid[] ids, CancellationToken ct)
    {
        if (ids.Length is 0 or > 64) throw new ArgumentException("Выберите слова из темы.");
        var topic = catalog.Topics.SingleOrDefault(x => x.Id == topicId);
        if (topic is null || ids.Any(id => !topic.Words.Any(x => x.Key == id))) throw new ArgumentException("Слова не принадлежат выбранной теме.");
        return await AddSelection(userId, topic.Words.Where(x => ids.Contains(x.Key)).ToArray(), ct);
    }

    internal async Task<int> AddSelection(Guid userId, VocabularyTopicSourceWord[] selected, CancellationToken ct, Guid? requiredSense = null)
    {
        var senses = await repository.TopicSenses(selected.Select(x => x.SourceRow).Distinct().ToArray(), ct);
        var words = selected.Select(source => {
            var sense = FindSense(senses, source);
            if (requiredSense is not null && sense?.Id != requiredSense)
                throw new ArgumentException("Исходное значение слова изменилось.");
            return new WordEntry
            {
                Id = source.Key,
                Ossetian = requiredSense is null ? source.Answer : sense!.Ossetian,
                Russian = requiredSense is null ? source.Clue : sense!.Russian,
                Published = true, DictionarySenseId = sense?.Id, DictionaryNote = sense?.Note ?? ""
            };
        }).ToArray();
        return await repository.AddTopicWords(userId, words, ct);
    }

    public async Task Rate(Guid userId, int topicId, Guid senseId, bool known, CancellationToken ct)
    {
        var wordId = await ResolveWord(topicId, senseId, ct);
        var now = clock.GetUtcNow();
        var stage = known ? WordReviewRules.KnownStage : -1;
        var dueAt = known ? now.Add(WordReviewRules.Intervals[stage]) : now;
        await repository.RateTopicWord(userId, wordId, stage, dueAt, known, now, ct);
    }

    private async Task<Guid> ResolveWord(int topicId, Guid id, CancellationToken ct)
    {
        var source = catalog.Topics.SingleOrDefault(x => x.Id == topicId)?.Words.FirstOrDefault(x => x.Key == id)
            ?? throw new ArgumentException("Слово не принадлежит выбранной теме.");
        var senses = await repository.TopicSenses([source.SourceRow], ct);
        var sense = FindSense(senses, source);
        return await repository.EnsureTopicWord(new() { Id = id, Ossetian = source.Answer, Russian = source.Clue,
            Published = true, DictionarySenseId = sense?.Id }, ct);
    }
}
