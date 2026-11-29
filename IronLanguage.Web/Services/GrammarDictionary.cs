using IronLanguage.Db;

namespace IronLanguage.Web.Services;

internal static class GrammarDictionary
{
    public static async Task<(GrammarSentenceWord[] Sentence, GrammarMeaningView[] Meanings)> Enrich(
        DictionaryService dictionary, GrammarSentenceWord[] sentence, CancellationToken ct)
    {
        if (sentence.Length == 0) return ([], []);
        var byKey = await dictionary.Matches(sentence.Select(x => x.Text), ct);
        var withMatches = sentence.Select(word => word with
        {
            Matches = byKey.GetValueOrDefault(DictionaryService.Key(word.Text), [])
        }).ToArray();
        var senseIds = withMatches.SelectMany(x => x.Matches).Select(x => x.SenseId).Distinct().ToArray();
        var meanings = DialogueDictionary.Meanings(await dictionary.Meanings(senseIds, ct))
            .Select(x => new GrammarMeaningView(x.Id, x.Ossetian, x.Russian, x.RussianHeadword, x.Note))
            .ToArray();
        return (withMatches, meanings);
    }
}
