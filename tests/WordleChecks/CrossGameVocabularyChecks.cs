// Real HTTP endpoints and PostgreSQL. Use a fresh migrated local database, without dictionary import.
using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using IronLanguage.Db;
using IronLanguage.Web.Services;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Npgsql;

internal static class CrossGameVocabularyChecks
{
    public static async Task Run(string root, WordleCatalog wordle)
    {
        var url = new Uri(Environment.GetEnvironmentVariable("ADAM_TEST_URL") ?? "");
        var connection = new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("ConnectionStrings__Adam"));
        if (!url.IsLoopback || connection.Host is not ("127.0.0.1" or "localhost") ||
            Environment.GetEnvironmentVariable("ADAM_WORDS_DISPOSABLE") != "1")
            throw new InvalidOperationException("Use a migrated disposable localhost database without dictionary import.");
        var options = new DbContextOptionsBuilder<AdamDbContext>().UseNpgsql(connection.ConnectionString).Options;
        await using var db = new AdamDbContext(options);
        var day = wordle.Data.StartDate;
        var answer = wordle.ForDay(day);
        var document = JsonSerializer.Deserialize<JsonElement>(File.ReadAllText(
            Path.Combine(root, "IronLanguage.Web/Data/word-connect/levels.json")));
        var level = document.GetProperty("levels").EnumerateArray().First(level => level.GetProperty("id").GetInt32() == 22);
        var circleWords = level.GetProperty("words").EnumerateArray().ToArray();
        var wordIndex = Array.FindIndex(circleWords, source => source.GetProperty("sourceRow").GetInt32() == answer.SourceRow &&
            source.GetProperty("sourceColumn").GetInt32() == answer.SourceColumn);
        if (wordIndex < 0) throw new InvalidOperationException("The shared word moved out of the reference level.");
        var letters = level.GetProperty("letters").GetString()!.ToCharArray();
        var tiles = answer.Word.ToUpperInvariant().Select(letter => {
            var index = Array.IndexOf(letters, letter);
            letters[index] = '\0';
            return index;
        }).ToArray();
        var circle = "/api/v1/word-connect/22/1";
        var checks = new List<string>();
        void Verify(bool pass, string message)
        {
            Console.WriteLine($"{(pass ? "PASS" : "FAIL")}: {message}");
            if (!pass) checks.Add(message);
        }

        if (await db.DictionarySenses.AnyAsync())
            throw new InvalidOperationException("Run on a fresh database before importing the dictionary.");
        var first = NewUser();
        var second = NewUser();
        var third = NewUser();
        var fourth = NewUser();
        var accounts = new[] { first, second, third, fourth };
        db.Users.AddRange(accounts.Select(x => x.User));
        db.WordleGames.AddRange(accounts.Select(x => new WordleGame
        {
            UserId = x.User.Id, Day = day, ExpectedWord = answer.Word, Russian = answer.Russian,
            GuessesJson = JsonSerializer.Serialize(new[] { answer.Word }), Revision = 1, Won = true
        }));
        await db.SaveChangesAsync();
        var ownerIds = accounts.Select(x => x.User.Id).ToArray();
        var clients = new List<HttpClient>();
        try
        {
            var players = new List<(HttpClient Client, string Token)>();
            foreach (var account in accounts)
            {
                var client = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false }) { BaseAddress = url };
                clients.Add(client);
                var login = await client.GetStringAsync("/account/login");
                using var loggedIn = await client.PostAsync("/account/login", new FormUrlEncodedContent(new Dictionary<string, string>
                {
                    ["Email"] = account.User.Email!, ["Password"] = account.Password, ["__RequestVerificationToken"] = Token(login)
                }));
                if (loggedIn.StatusCode != HttpStatusCode.Redirect) throw new InvalidOperationException("Fixture login failed.");
                var token = Token(await client.GetStringAsync("/games/word-connect"));
                players.Add((client, token));
                using var solved = await Post(players[^1], circle + "/check", tiles);
                if (!solved.IsSuccessStatusCode || !JsonSerializer.Deserialize<JsonElement>(
                    await solved.Content.ReadAsStringAsync()).GetProperty("found").GetBoolean())
                    throw new InvalidOperationException("Could not solve the reference word through the Circle API.");
            }

            var circleSave = circle + $"/vocabulary/{wordIndex + 1}";
            const string wordleSave = "/api/v1/wordle/vocabulary";
            // Race on a Circle-only word not touched by the sequential checks. Hold a conflicting table lock
            // until two different HTTP request connections are actually waiting to make their first save.
            var sibling = circleWords[0];
            var siblingText = sibling.GetProperty("word").GetString()!;
            var siblingRow = sibling.GetProperty("sourceRow").GetInt32();
            var siblingColumn = sibling.GetProperty("sourceColumn").GetInt32();
            var siblingKey = new VocabularyTopicSourceWord(siblingText, "", siblingRow, siblingColumn).Key;
            var siblingLetters = level.GetProperty("letters").GetString()!.ToCharArray();
            var siblingTiles = siblingText.Select(letter => {
                var index = Array.IndexOf(siblingLetters, letter);
                siblingLetters[index] = '\0';
                return index;
            }).ToArray();
            foreach (var player in players.Skip(2))
            {
                using var solved = await Post(player, circle + "/check", siblingTiles);
                solved.EnsureSuccessStatusCode();
            }
            var parallel = await ParallelFirstSaves(db, players[2], players[3], circle + "/vocabulary/1");
            Verify(parallel.Select(response => (int)response.StatusCode).SequenceEqual([200, 200]),
                "Two users' simultaneous first saves both return success: " + string.Join(", ", parallel.Select(x => (int)x.StatusCode)));
            foreach (var response in parallel) response.Dispose();
            Verify(await db.Words.CountAsync(w => w.Id == siblingKey) == 1 &&
                await db.SavedWords.CountAsync(w => w.WordId == siblingKey && ownerIds.Contains(w.UserId)) == 2,
                "One shared word row and two independent saved links");

            await Success(players[0], circleSave);
            var originalId = await db.SavedWords.Where(w => w.UserId == first.User.Id).Select(w => w.WordId).SingleAsync();
            var progress = new WordReviewState { UserId = first.User.Id, WordId = originalId, Stage = 3 };
            db.WordReviewStates.Add(progress);
            await db.SaveChangesAsync();
            await Success(players[0], wordleSave, new { day });
            await Success(players[0], circleSave);
            var firstCards = await db.SavedWords.Where(w => w.UserId == first.User.Id).Select(w => w.WordId).ToArrayAsync();
            Verify(firstCards.Length == 1 && firstCards.Contains(originalId),
                $"Circle → Five Letters → retry: {firstCards.Length} visible card(s); original ID kept");
            Verify(await db.WordReviewStates.AnyAsync(state => state.UserId == first.User.Id && state.WordId == originalId && state.Stage == 3),
                "Previously accrued review stage remains unchanged");

            // Remove only fixture records from this disposable database to exercise the reverse order
            // with an unimported dictionary and genuinely new shared word as well.
            if (Environment.GetEnvironmentVariable("ADAM_WORDS_SCREENSHOTS") is { } screenshots)
                await Screenshot(root, url, first.User.Email!, first.Password, screenshots);
            await db.WordReviewStates.Where(w => w.UserId == first.User.Id).ExecuteDeleteAsync();
            await db.SavedWords.Where(w => w.UserId == first.User.Id).ExecuteDeleteAsync();
            var sourceSense = await db.DictionarySenses.SingleAsync(s => s.SourceRow == answer.SourceRow && s.SourceColumn == answer.SourceColumn);
            await db.Words.Where(w => w.Id == originalId || w.DictionarySenseId == sourceSense.Id).ExecuteDeleteAsync();
            await db.DictionarySenses.Where(s => s.Id == sourceSense.Id).ExecuteDeleteAsync();

            await Success(players[1], wordleSave, new { day });
            await Success(players[1], circleSave);
            Verify(await db.SavedWords.CountAsync(w => w.UserId == second.User.Id) == 1,
                "Five Letters → Circle before dictionary import: only one card");
            Verify(JsonSerializer.Deserialize<int[]>(await players[1].Client.GetStringAsync(circle + "/vocabulary"))!.Contains(wordIndex + 1),
                "Circle marks a word already saved from Five Letters");
            var linked = await db.SavedWords.Where(w => w.UserId == second.User.Id).Select(w => w.Word).SingleAsync();
            // Model a distinct source sense with the exact same spelling (no invented user content).
            // The test-only duplicate spelling cannot collapse based on the word form.
            var differentSense = new DictionarySense { SourceRow = -1, SourceColumn = -1, Ossetian = linked.Ossetian, Russian = linked.Russian };
            db.DictionarySenses.Add(differentSense);
            await db.SaveChangesAsync();
            try
            {
                var different = new WordEntry { Ossetian = linked.Ossetian, Russian = linked.Russian, DictionarySenseId = differentSense.Id, Published = true };
                Verify(await new EfWordReviewRepository(db).AddTopicWords(second.User.Id, [different], default) == 1 &&
                    await db.SavedWords.CountAsync(w => w.UserId == second.User.Id) == 2,
                    "Two source senses with identical display text stay separate");
            }
            finally
            {
                await db.Words.Where(w => w.DictionarySenseId == differentSense.Id).ExecuteDeleteAsync();
                await db.DictionarySenses.Where(s => s.Id == differentSense.Id).ExecuteDeleteAsync();
            }
        }
        finally
        {
            foreach (var client in clients) client.Dispose();
            await db.Users.Where(user => ownerIds.Contains(user.Id)).ExecuteDeleteAsync();
        }
        if (checks.Count > 0) throw new Exception(string.Join("; ", checks));
    }

    private static (UserAccount User, string Password) NewUser()
    {
        var email = $"cross-game-{Guid.NewGuid():N}@example.invalid";
        var user = new UserAccount { Email = email, UserName = email, NormalizedEmail = email.ToUpperInvariant(),
            NormalizedUserName = email.ToUpperInvariant(), EmailConfirmed = true, PublicName = "Ученик" };
        var password = "Aa1!" + Guid.NewGuid().ToString("N");
        user.PasswordHash = new PasswordHasher<UserAccount>().HashPassword(user, password);
        return (user, password);
    }

    private static string Token(string html) => WebUtility.HtmlDecode(
        Regex.Match(html, "name=\"__RequestVerificationToken\"[^>]*value=\"([^\"]+)\"").Groups[1].Value);
    private static async Task<HttpResponseMessage> Post((HttpClient Client, string Token) player, string route, object? body = null)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, route);
        if (body is not null) request.Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");
        request.Headers.Add("RequestVerificationToken", player.Token);
        return await player.Client.SendAsync(request);
    }

    private static async Task Success((HttpClient Client, string Token) player, string route, object? body = null)
    {
        using var response = await Post(player, route, body);
        response.EnsureSuccessStatusCode();
    }

    private static async Task<HttpResponseMessage[]> ParallelFirstSaves(AdamDbContext db,
        (HttpClient Client, string Token) one, (HttpClient Client, string Token) two, string route)
    {
        await using var gate = await db.Database.BeginTransactionAsync();
        await db.Database.ExecuteSqlRawAsync("LOCK TABLE \"Words\" IN SHARE MODE");
        var a = Post(one, route);
        var b = Post(two, route);
        try
        {
            var timeout = DateTime.UtcNow.AddSeconds(10);
            // Unfixed: both INSERTs block on the table. Fixed: one INSERT and one same-word advisory lock block.
            while (DateTime.UtcNow < timeout)
            {
                await db.Database.ExecuteSqlRawAsync("SELECT pg_stat_clear_snapshot()");
                var waiters = await db.Database.SqlQueryRaw<int>("""
                    SELECT COUNT(*)::int AS "Value" FROM pg_stat_activity
                    WHERE datname = current_database() AND pid <> pg_backend_pid()
                      AND wait_event_type = 'Lock'
                      AND (query LIKE '%INSERT INTO "Words"%' OR query LIKE '%pg_advisory_xact_lock%')
                    """).SingleAsync();
                if (waiters == 2) break;
                if (a.IsCompleted || b.IsCompleted)
                    throw new InvalidOperationException("A concurrent save returned before reaching the lock barrier.");
                await Task.Delay(40);
            }
            if (DateTime.UtcNow >= timeout) throw new TimeoutException("Both PostgreSQL sessions did not reach the barrier.");
        }
        finally { await gate.CommitAsync(); }
        return await Task.WhenAll(a, b);
    }

    private static async Task Screenshot(string root, Uri url, string email, string password, string output)
    {
        var start = new System.Diagnostics.ProcessStartInfo("node", "tests/cross-game-vocabulary-screenshot.cjs") { WorkingDirectory = root };
        start.Environment["ADAM_QA_EMAIL"] = email;
        start.Environment["ADAM_QA_PASSWORD"] = password;
        start.Environment["ADAM_TEST_URL"] = url.ToString();
        start.Environment["ADAM_WORDS_SCREENSHOTS"] = output;
        using var process = System.Diagnostics.Process.Start(start)!;
        await process.WaitForExitAsync();
        if (process.ExitCode != 0) throw new Exception("Could not capture personal vocabulary screenshots.");
    }
}
