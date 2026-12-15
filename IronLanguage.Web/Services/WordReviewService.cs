using System.Text;
using System.Text.Json;
using IronLanguage.Db;

namespace IronLanguage.Web.Services;

public sealed record ReviewCardSnapshot(Guid WordId, bool Reverse, string Prompt, string[] Answers, string Kind,
    string[] Options, int Stage, DateTimeOffset? DueAt, bool NewWord, string PracticeKind = "input", string[]? PracticeOptions = null,
    ReviewCardSnapshot? Opposite = null, bool InitialPractice = false, ReviewCardSnapshot[]? Pairs = null);
public sealed record ReviewAnswerResult(bool Correct, string Expected, DateTimeOffset NextDue, string? Answer = null);
public sealed record ReviewPairView(Guid WordId, string Prompt, string? Expected, bool? Correct);
public sealed record ReviewPairBatch(int[] Submission, ReviewAnswerResult?[] Results);
public sealed record ReviewCardView(Guid WordId, string Direction, string Prompt, string Kind, string[] Options, string? Translation, ReviewPairView[]? Pairs = null, int[]? PairIndices = null, string? Reason = null);
public sealed record ReviewSessionView(Guid Id, int Index, int Total, string Mode, bool Revealed,
    ReviewCardView? Card, ReviewAnswerResult? Result, int Correct, int Errors, int Skipped, int Points, int SeenWords, int TotalWords);
public sealed record ReviewCommand(int Index, string Action, string? Answer = null, bool? Known = null, int[]? PairIndices = null);

public sealed class ReviewSessionChangedException() : InvalidOperationException(
    "Занятие изменилось в другой вкладке. Проверьте текущее занятие перед заменой.");

public static class WordReviewRules
{
    public const int KnownStage = 5;
    private const int SessionCardLimit = 100;
    public static readonly TimeSpan[] Intervals = [TimeSpan.FromHours(4), TimeSpan.FromHours(12), TimeSpan.FromDays(1),
        TimeSpan.FromDays(6), TimeSpan.FromDays(12), TimeSpan.FromDays(48), TimeSpan.FromDays(96)];
    public static string Normalize(string text) => string.Join(' ', text.Normalize(NormalizationForm.FormD)
        .Replace("\u0301", "").Replace("\u0341", "").Replace('æ', 'ӕ').Replace('Æ', 'Ӕ')
        .Normalize(NormalizationForm.FormC).ToLowerInvariant().Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));

    public static void Apply(WordReviewState state, bool correct, bool choice, DateTimeOffset now)
    {
        var previous = state.Stage;
        var day = DateOnly.FromDateTime(now.UtcDateTime);
        if (correct)
        {
            if (choice && state.LastChoiceDay != day)
            {
                state.ChoiceDays++;
                state.LastChoiceDay = day;
            }
            state.Stage = Math.Min(7, previous + 1);
            // Recognition is an introduction, never a way to mark a word mastered.
            if (choice) state.Stage = Math.Max(previous, Math.Min(state.Stage, state.ChoiceDays >= 3 ? 3 : 2));
            if (!choice && previous >= 4) state.Mastered = true;
        }
        else
        {
            state.Stage = Math.Max(0, previous - 1);
            state.Errors++;
            if (choice) { state.ChoiceDays = 0; state.LastChoiceDay = null; }
            state.Mastered = false;
        }
        state.DueAt = state.Stage == 7 ? now.AddMonths(6) : now.Add(Intervals[state.Stage]);
    }

    public static ReviewCardSnapshot[] Order(IEnumerable<ReviewCardSnapshot> candidates, string mode)
    {
        var pending = candidates.ToList();
        var result = new List<ReviewCardSnapshot>();
        var reviewRun = 0;
        // Cap the interleaved queue, not its input: a large backlog must not crowd out new words.
        while (pending.Count > 0 && result.Count < SessionCardLimit)
        {
            var recent = result.TakeLast(3).Select(x => x.WordId).ToHashSet();
            bool Eligible(ReviewCardSnapshot item) => !recent.Contains(item.WordId) &&
                (!item.Reverse || !item.NewWord || result.Any(x => x.WordId == item.WordId && !x.Reverse));
            var preferNew = mode == "new" || mode == "mixed" && reviewRun >= 3;
            var next = pending.FirstOrDefault(x => x.NewWord == preferNew && Eligible(x)) ?? pending.FirstOrDefault(Eligible);
            if (next is null) break; // The opposite direction waits for another session if there aren't three other cards.
            result.Add(next); pending.Remove(next);
            reviewRun = next.NewWord ? 0 : reviewRun + 1;
        }
        return result.ToArray();
    }

    public static string[] PairOptions(IReadOnlyList<string> answers)
    {
        if (answers.Count < 2) throw new ArgumentException("Для подбора пар нужны как минимум два слова.");
        var permutations = new List<int[]>();
        var indices = new int[answers.Count];
        var used = new bool[answers.Count];
        void Build(int position)
        {
            if (position == indices.Length) { permutations.Add((int[])indices.Clone()); return; }
            for (var index = 0; index < indices.Length; index++)
            {
                if (used[index] || index == position) continue;
                used[index] = true; indices[position] = index;
                Build(position + 1);
                used[index] = false;
            }
        }
        Build(0);
        return permutations[Random.Shared.Next(permutations.Count)].Select(index => answers[index]).ToArray();
    }
}

public sealed class WordReviewService(IWordReviewRepository repository, TimeProvider clock)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    // PostgreSQL stores microseconds; keep the JSON snapshot at the same precision.
    private DateTimeOffset Now
    {
        get { var now = clock.GetUtcNow(); return new(now.UtcTicks - now.UtcTicks % 10, TimeSpan.Zero); }
    }
    private static ReviewCardSnapshot[] Cards(WordReviewSession session) => JsonSerializer.Deserialize<ReviewCardSnapshot[]>(session.ItemsJson, Json) ?? [];
    private static IEnumerable<Guid> Words(ReviewCardSnapshot card) => card.Pairs?.Select(x => x.WordId) ?? [card.WordId];
    private static void Store(WordReviewSession session, IEnumerable<ReviewCardSnapshot> cards) => session.ItemsJson = JsonSerializer.Serialize(cards, Json);
    private static ReviewPairBatch? Batch(WordReviewSession session) => session.ResultJson is null ? null : JsonSerializer.Deserialize<ReviewPairBatch>(session.ResultJson, Json);
    private static void Advance(WordReviewSession session)
    {
        session.Index++; session.Revealed = false; session.ResultJson = null;
        var cards = Cards(session).ToList();
        var recent = cards.Take(session.Index).TakeLast(3).SelectMany(Words).ToHashSet();
        var next = cards.FindIndex(session.Index, x => !Words(x).Any(recent.Contains));
        if (next < 0) cards = cards.Take(session.Index).ToList();
        else if (next > session.Index) { var item = cards[next]; cards.RemoveAt(next); cards.Insert(session.Index, item); }
        Store(session,cards);
    }

    private static bool IsImmediatePractice(WordReviewSession session, ReviewCardSnapshot[] cards)
    {
        var item = cards.ElementAtOrDefault(session.Index);
        return session.ResultJson is null && item is { InitialPractice: true, Kind: "choice" or "input" } &&
            !cards.Take(session.Index).Any(previous => Words(previous).Contains(item.WordId));
    }

    private static void DeferImmediatePractice(WordReviewSession session)
    {
        var cards = Cards(session);
        if (!IsImmediatePractice(session, cards)) return;
        var practice = cards[session.Index];
        // Old snapshots replaced the introduction in place. Keep it in the history for spacing.
        cards[session.Index] = practice with { Kind = "cards", Options = [], InitialPractice = false };
        var opposite = cards.Skip(session.Index + 1).FirstOrDefault(card => card.WordId == practice.WordId && card.Reverse != practice.Reverse);
        QueuePractice(session, cards, practice, opposite);
    }

    private static void QueuePractice(WordReviewSession session, ReviewCardSnapshot[] cards, ReviewCardSnapshot practice, ReviewCardSnapshot? opposite)
    {
        var pending = cards.Skip(session.Index + 1).Where(card => !Words(card).Contains(practice.WordId)).ToArray();
        var reordered = pending.Take(3).Append(practice).Concat(pending.Skip(3));
        if (opposite is not null) reordered = reordered.Append(opposite);
        Store(session, cards.Take(session.Index + 1).Concat(reordered));
        Advance(session);
    }
    public static ReviewSessionView View(WordReviewSession session)
    {
        var cards = Cards(session);var item = cards.ElementAtOrDefault(session.Index);
        ReviewAnswerResult? result=null;ReviewPairView[]? pairs=null;int[]? submission=null;
        if(item?.Kind=="pairs")
        {
            var batch=Batch(session);var complete=batch is not null && batch.Results.All(x=>x is not null);
            submission=batch?.Submission;
            if(complete)result=new(batch!.Results.All(x=>x!.Correct),"",batch.Results.Min(x=>x!.NextDue));
            pairs=item.Pairs!.Select((x,i)=>new ReviewPairView(x.WordId,x.Prompt,complete?batch!.Results[i]!.Expected:null,complete?batch!.Results[i]!.Correct:null)).ToArray();
        }
        else if(session.ResultJson is not null)result=JsonSerializer.Deserialize<ReviewAnswerResult>(session.ResultJson,Json);
        string? reason = null;
        if (item?.Kind is "choice" or "input")
        {
            var opposite = cards.Take(session.Index).Any(previous =>
                previous.Kind != "cards" && previous.Reverse != item.Reverse && Words(previous).Contains(item.WordId));
            reason = opposite ? "opposite" : item.InitialPractice ? "initial-practice" : null;
        }
        var card=item is null?null:new ReviewCardView(item.WordId,item.Reverse?"Русский → осетинский":"Осетинский → русский",item.Prompt,item.Kind,item.Options,
            item.Kind=="cards" && session.Revealed || item.Kind!="pairs" && result is not null ? item.Answers[0] : null,pairs,submission,reason);
        var seenWords = cards.Take(session.Index + (result is null ? 0 : 1)).SelectMany(Words).Distinct().Count();
        var totalWords = cards.SelectMany(Words).Distinct().Count();
        return new(session.Id, session.Index, cards.Length, session.Mode, session.Revealed, card, result,
            session.Correct, session.Errors, session.Skipped, session.Points, seenWords, totalWords);
    }
    private static bool Expired(WordReviewSession session, DateTimeOffset now) =>
        session.StartedAt <= now.AddDays(-7);

    private static ReviewSessionView? Resume(WordReviewSession? session, DateTimeOffset now)
    {
        if (session is null || Expired(session, now)) return null;
        // Present old snapshots in their migrated form without writing during GET.
        if (IsImmediatePractice(session, Cards(session))) DeferImmediatePractice(session);
        return View(session);
    }

    public async Task<ReviewSessionView?> Current(Guid userId, CancellationToken ct) =>
        Resume(await repository.Session(userId, ct), Now);

    private static ReviewCardSnapshot PairRound(IReadOnlyList<ReviewCardSnapshot> group) => group[0] with
    {
        Kind = "pairs", Prompt = "Соедините слова и переводы",
        Options = WordReviewRules.PairOptions(group.Select(x => x.Answers[0]).ToArray()), Pairs = group.ToArray()
    };

    private static ReviewCardSnapshot? WithoutSkipped(ReviewCardSnapshot card, HashSet<Guid> skipped)
    {
        if (card.Pairs is null) return skipped.Contains(card.WordId) ? null : card;
        var remaining = card.Pairs.Where(x => !skipped.Contains(x.WordId)).ToArray();
        if (remaining.Length == card.Pairs.Length) return card;
        // A later matching round may also contain words the learner did not skip.
        // Each child keeps its original options, direction and deadline.
        return remaining.Length switch { 0 => null, 1 => remaining[0], _ => PairRound(remaining) };
    }

    private static ReviewCardSnapshot[] PairRounds(ReviewCardSnapshot[] cards)
    {
        var output=new List<ReviewCardSnapshot>();var rounds=0;
        for(var i=0;i<cards.Length;)
        {
            var group=new List<ReviewCardSnapshot>();
            if(cards[i].Kind=="choice")for(var j=i;j<cards.Length && group.Count<4;j++)
            {
                var candidate=cards[j];
                if(candidate.Kind!="choice" || candidate.Reverse!=cards[i].Reverse || group.Any(x=>x.WordId==candidate.WordId || WordReviewRules.Normalize(x.Prompt)==WordReviewRules.Normalize(candidate.Prompt) || x.Answers.Select(WordReviewRules.Normalize).Intersect(candidate.Answers.Select(WordReviewRules.Normalize)).Any()))break;
                group.Add(candidate);
            }
            if(group.Count>=2 && rounds++%2==0)
            {
                output.Add(PairRound(group));
                i += group.Count;
            }
            else output.Add(cards[i++]);
        }
        return output.ToArray();
    }
    public async Task<ReviewSessionView> Start(Guid userId, string mode, CancellationToken ct,
        bool protectCurrent = false, Guid? expectedSessionId = null)
    {
        if (mode is not ("new" or "due" or "mixed")) throw new ArgumentException("Выберите режим занятия.");
        var session = await repository.Start(userId, async previous =>
        {
            var now = Now;
            if (protectCurrent || expectedSessionId.HasValue)
            {
                var current = Resume(previous, now);
                var activeId = current?.Card is null ? (Guid?)null : current.Id;
                if (activeId != expectedSessionId) throw new ReviewSessionChangedException();
            }
            return await Prepare(userId, mode, now, ct);
        }, ct);
        return View(session);
    }

    private async Task<WordReviewSession> Prepare(Guid userId, string mode, DateTimeOffset now, CancellationToken ct)
    {
        var settings = await repository.Settings(userId, ct);
        var sources = await repository.Sources(userId, ct);
        var pool = sources.Select(x => x.Saved.Word).ToArray();
        var candidates = new List<(DateTimeOffset Due, ReviewCardSnapshot Card)>();
        var forwardAnswers = pool.Where(x => !string.IsNullOrWhiteSpace(x.Ossetian) && !string.IsNullOrWhiteSpace(x.Russian))
            .GroupBy(x => WordReviewRules.Normalize(x.Ossetian)).ToDictionary(x => x.Key, x => x.Select(w => w.Russian).Distinct().ToArray());
        var backwardAnswers = pool.Where(x => !string.IsNullOrWhiteSpace(x.Ossetian) && !string.IsNullOrWhiteSpace(x.Russian))
            .GroupBy(x => WordReviewRules.Normalize(x.Russian)).ToDictionary(x => x.Key, x => x.Select(w => w.Ossetian).Distinct().ToArray());
        var forwardOptions = forwardAnswers.Values.SelectMany(x => x).DistinctBy(WordReviewRules.Normalize).ToArray();
        var backwardOptions = backwardAnswers.Values.SelectMany(x => x).DistinctBy(WordReviewRules.Normalize).ToArray();
        static bool Fresh(ReviewSource source) => (source.Forward is null || source.Forward.Stage < 0 && source.Forward.DueAt is null) &&
            (source.Backward is null || source.Backward.Stage < 0 && source.Backward.DueAt is null);
        static DateTimeOffset FirstDue(ReviewSource source)
        {
            var forward = source.Forward?.DueAt ?? source.Saved.AddedAt;
            var backward = source.Backward?.DueAt ?? source.Saved.AddedAt;
            return forward < backward ? forward : backward;
        }
        // Different dictionary senses can have the same spelling. Select at most one
        // eligible sense per spelling for this session, while retaining all confirmed
        // translations in the answer pool above.
        var eligibleSources = sources.Where(source =>
                !string.IsNullOrWhiteSpace(source.Saved.Word.Ossetian) && !string.IsNullOrWhiteSpace(source.Saved.Word.Russian) &&
                (mode != "new" || Fresh(source)) && (mode != "due" || !Fresh(source)) &&
                (Fresh(source) || source.Forward?.DueAt is null || source.Forward.DueAt <= now ||
                    source.Backward?.DueAt is null || source.Backward.DueAt <= now))
            .OrderBy(Fresh).ThenBy(FirstDue)
            .ThenBy(x => x.Saved.AddedAt).ThenBy(x => x.Saved.WordId)
            .DistinctBy(x => WordReviewRules.Normalize(x.Saved.Word.Ossetian));
        foreach(var source in eligibleSources)
        {
            var word=source.Saved.Word;var fresh=Fresh(source);
            ReviewCardSnapshot Practice(bool reverse,WordReviewState? state)
            {
                var answers=(reverse ? backwardAnswers : forwardAnswers)[WordReviewRules.Normalize(reverse ? word.Russian : word.Ossetian)];
                var kind=!settings.DirectInput&&(state?.ChoiceDays??0)<3&&(state?.Stage??-1)<3?"choice":"input";string[] options=[];
                if(kind=="choice")
                {
                    var correct=answers.Select(WordReviewRules.Normalize).ToHashSet();
                    var optionsPool = reverse ? backwardOptions : forwardOptions;
                    // Randomly probe the precomputed distinct options; stop as soon as three alternatives are found.
                    var start = Random.Shared.Next(optionsPool.Length);
                    var distractors = Enumerable.Range(0, optionsPool.Length).Select(i => optionsPool[(start + i) % optionsPool.Length])
                        .Where(x => !correct.Contains(WordReviewRules.Normalize(x))).Take(3).ToArray();
                    if(distractors.Length==0)kind="input";else options=distractors.Append(answers[0]).OrderBy(_=>Random.Shared.Next()).ToArray();
                }
                return new(word.Id,reverse,reverse?word.Russian:word.Ossetian,answers,kind,options,state?.Stage??-1,state?.DueAt,fresh);
            }
            if (fresh)
            {
                var forward = Practice(false, source.Forward);
                candidates.Add((source.Saved.AddedAt, forward with
                {
                    Kind = "cards", Options = [], PracticeKind = forward.Kind, PracticeOptions = forward.Options,
                    Opposite = Practice(true, source.Backward)
                }));
                continue;
            }

            // Compare individual deadlines even for the two directions of the same word.
            // Never replace a null stage deadline in the snapshot used for stale-answer checks.
            if (source.Forward?.DueAt is null || source.Forward.DueAt <= now)
                candidates.Add((source.Forward?.DueAt ?? source.Saved.AddedAt, Practice(false, source.Forward)));
            if (source.Backward?.DueAt is null || source.Backward.DueAt <= now)
                candidates.Add((source.Backward?.DueAt ?? source.Saved.AddedAt, Practice(true, source.Backward)));
        }
        if (candidates.Count == 0) throw new ArgumentException("Нет слов для выбранного режима занятия.");
        var ordered = WordReviewRules.Order(candidates.OrderBy(x => x.Due).Select(x => x.Card), mode);
        return new WordReviewSession
        {
            UserId = userId, StartedAt = now, Mode = mode,
            ItemsJson = JsonSerializer.Serialize(PairRounds(ordered), Json)
        };
    }

    private async Task<ReviewSessionView?> Match(Guid userId,Guid id,ReviewCommand input,ReviewCardSnapshot round,DateTimeOffset now,CancellationToken ct)
    {
        var choices=input.PairIndices??[];var pairs=round.Pairs!;
        if(choices.Length!=pairs.Length || choices.Any(x=>x<0||x>=round.Options.Length) || choices.Distinct().Count()!=choices.Length)throw new ArgumentException("Соедините каждое слово с одним переводом.");
        var result = await repository.MutateBatch(userId, id, pairs.Select(x => (x.WordId, x.Reverse)).ToArray(), now, (current, entries) =>
        {
            if (input.Index < current.Index) return new bool[pairs.Length];
            if (input.Index != current.Index || Cards(current).ElementAtOrDefault(input.Index)?.Kind != "pairs")
                throw new InvalidOperationException("Занятие изменилось. Обновите страницу.");
            var batch = Batch(current) ?? new ReviewPairBatch(choices, new ReviewAnswerResult?[pairs.Length]);
            if (!batch.Submission.SequenceEqual(choices)) throw new InvalidOperationException("Эти пары уже отправлены. Продолжите занятие.");
            // Validate every remaining pair before changing any state.
            for (var i = 0; i < pairs.Length; i++)
            {
                if (batch.Results[i] is not null) continue;
                var (state, saved) = entries[i]; var pair = pairs[i];
                if (saved is null || (!saved.Word.Published && saved.Word.PersonalOwnerId != userId) || saved.Word.Archived || state is null) throw new InvalidOperationException("Слово недоступно. Пропустите это задание.");
                if (state.Stage != pair.Stage || state.DueAt != pair.DueAt) throw new InvalidOperationException("Расписание изменилось. Начните новое занятие.");
            }
            var awards = new bool[pairs.Length];
            for (var i = 0; i < pairs.Length; i++)
            {
                if (batch.Results[i] is not null) continue;
                var (state, saved) = entries[i]; var pair = pairs[i];
                var correct = pair.Answers.Any(x => WordReviewRules.Normalize(x) == WordReviewRules.Normalize(round.Options[choices[i]]));
                WordReviewRules.Apply(state!, correct, true, now); saved!.ReviewedAt = now;
                if (correct) current.Correct++; else current.Errors++;
                batch.Results[i] = new(correct, pair.Answers[0], state!.DueAt!.Value); awards[i] = correct;
            }
            current.ResultJson = JsonSerializer.Serialize(batch, Json);
            return awards;
        }, ct);
        return result is null ? null : View(result);
    }
    public async Task<ReviewSessionView?> Command(Guid userId,Guid id,ReviewCommand command,CancellationToken ct)
    {
        if(command.Index<0||command.Answer?.Length>1000||command.PairIndices?.Length>4||command.Action is not("reveal" or "answer" or "next" or "skip" or "finish"))throw new ArgumentException("Некорректное действие.");
        var snapshot = await repository.Session(userId, ct);
        var now = Now;
        if (snapshot is null || snapshot.Id != id || Expired(snapshot, now)) return null;
        if (IsImmediatePractice(snapshot, Cards(snapshot)))
        {
            snapshot = await repository.Mutate(userId,id,null,false,now,(current,_,_) => { DeferImmediatePractice(current); return false; },ct);
            if (snapshot is null) return null;
        }
        var item=Cards(snapshot).ElementAtOrDefault(command.Index);
        if(item?.Kind=="pairs"&&command.Action=="answer")return await Match(userId,id,command,item,now,ct);
        var session=await repository.Mutate(userId,id,item?.WordId,item?.Reverse??false,now,(current,state,saved)=>
        {
            if(command.Index<current.Index)return false;
            if(command.Index!=current.Index||item is null)throw new InvalidOperationException("Занятие изменилось в другой вкладке. Обновите страницу.");
            if(command.Action=="finish"){current.Index=Cards(current).Length;current.Revealed=false;current.ResultJson=null;return false;}
            if(command.Action is "skip" or "next")
            {
                if(command.Action=="next"&&(current.ResultJson is null || item.Kind=="pairs"&&Batch(current)!.Results.Any(x=>x is null)))throw new ArgumentException("Сначала ответьте или пропустите задание.");
                if (current.ResultJson is null)
                {
                    current.Skipped++;
                    var skipped = Words(item).ToHashSet();
                    var cards = Cards(current);
                    var pending = cards.Skip(current.Index + 1).Select(card => WithoutSkipped(card, skipped)).OfType<ReviewCardSnapshot>();
                    Store(current, cards.Take(current.Index + 1).Concat(pending));
                }
                Advance(current);return false;
            }
            if(current.ResultJson is not null)return false;
            if (IsImmediatePractice(current, Cards(current)))
            {
                DeferImmediatePractice(current);
                return false;
            }
            if(saved is null||(!saved.Word.Published && saved.Word.PersonalOwnerId != userId)||saved.Word.Archived)throw new InvalidOperationException("Слово больше недоступно. Пропустите его.");
            if(command.Action=="reveal")
            {
                if(item.Kind!="cards")throw new ArgumentException("Переворот доступен только для знакомства со словом.");current.Revealed=true;return false;
            }
            // Retrying a diagnostic answer must not answer the practice task that replaced it.
            if(command.Known is not null && item.Kind!="cards")return false;
            if(state is null||state.Stage!=item.Stage||state.DueAt!=item.DueAt)throw new InvalidOperationException("Расписание изменилось. Начните новое занятие.");
            bool correct;
            if(item.Kind=="cards")
            {
                if(!current.Revealed||command.Known is null)throw new ArgumentException("Сначала откройте перевод и оцените ответ.");
                if(command.Known==false)
                {
                    state.Mastered=false;state.Stage=state.Stage<0?-1:Math.Max(0,state.Stage-1);state.DueAt=now;
                    var practice=item with {Kind=item.PracticeKind,Options=item.PracticeOptions??[],Stage=state.Stage,DueAt=now,InitialPractice=item.Stage<0,Opposite=null,NewWord=false};
                    var opposite = item.Opposite;
                    var reverse = opposite is null ? null : opposite with
                    {
                        Stage = opposite.Stage < 0 ? -1 : Math.Max(0, opposite.Stage - 1),
                        DueAt = now, InitialPractice = opposite.Stage < 0, NewWord = false
                    };
                    QueuePractice(current, Cards(current), practice, reverse);
                    return new ReviewWrite(false, Introduce: true);
                }
                correct=true;
            }
            else
            {
                if(string.IsNullOrWhiteSpace(command.Answer))throw new ArgumentException("Введите или выберите перевод.");
                if(item.Kind=="choice"&&!item.Options.Contains(command.Answer))throw new ArgumentException("Выберите один из предложенных ответов.");
                correct=item.Answers.Any(x=>WordReviewRules.Normalize(x)==WordReviewRules.Normalize(command.Answer));
            }
            if(item.InitialPractice)state.Stage=-1;
            WordReviewRules.Apply(state,correct,item.Kind=="choice",now);
            if(item.Kind=="cards")
            {
                state.Mastered=true;state.Stage=Math.Max(WordReviewRules.KnownStage,state.Stage);state.DueAt=state.Stage==7?now.AddMonths(6):now.Add(WordReviewRules.Intervals[state.Stage]);
                Store(current,Cards(current).Where((x,i)=>i<=current.Index||!Words(x).Contains(item.WordId)));
            }
            if(correct)current.Correct++;else current.Errors++;saved.ReviewedAt=now;
            current.ResultJson=JsonSerializer.Serialize(new ReviewAnswerResult(correct,item.Answers[0],state.DueAt!.Value,command.Answer),Json);
            return new ReviewWrite(correct,MarkKnown:item.Kind=="cards");
        },ct);
        return session is null?null:View(session);
    }
}
