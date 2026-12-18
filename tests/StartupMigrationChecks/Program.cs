using System.Diagnostics;
using System.Reflection;
using IronLanguage.Db;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql;

var original = new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("ConnectionStrings__Adam")
    ?? throw new Exception("Укажите отдельную локальную тестовую базу в ConnectionStrings__Adam."));
if (original.Host is not ("localhost" or "127.0.0.1" or "::1") || string.IsNullOrWhiteSpace(original.Database))
    throw new Exception("Тесты запускаются только на локальной БД.");
var webRoot = Path.GetFullPath("IronLanguage.Web");
var configuration = Assembly.GetExecutingAssembly().GetCustomAttribute<AssemblyConfigurationAttribute>()!.Configuration;
var dll = Path.Combine(webRoot, "bin", configuration, "net10.0", "IronLanguage.Web.dll");
var checks = 0;
void Check(bool ok, string message)
{
    if (!ok) throw new Exception(message);
    checks++;
}

static NpgsqlConnectionStringBuilder Target(string connection)
{
    var db = new NpgsqlConnectionStringBuilder(connection);
    return new() { Host = db.Host, Port = db.Port, Database = db.Database, SearchPath = db.SearchPath };
}

async Task Run(string connection, string? command = null, string environment = "Development",
    string? auto = null, bool ci = false, string? failure = null, string? approved = null,
    string? pgOptions = null)
{
    var start = new ProcessStartInfo("dotnet")
    {
        WorkingDirectory = webRoot, UseShellExecute = false, RedirectStandardOutput = true, RedirectStandardError = true
    };
    start.ArgumentList.Add(dll);
    if (command is not null)
        foreach (var argument in command.Split(' ')) start.ArgumentList.Add(argument);
    start.Environment["ConnectionStrings__Adam"] = connection;
    start.Environment["DOTNET_ENVIRONMENT"] = start.Environment["ASPNETCORE_ENVIRONMENT"] = environment;
    start.Environment["ASPNETCORE_URLS"] = "http://127.0.0.1:0";
    start.Environment["DataProtection__KeysDirectory"] = Path.GetFullPath(".run-local/migration-checks/keys");
    start.Environment["Logging__LogLevel__Microsoft.Hosting.Lifetime"] = "Information";
    // Also mask the developer's User Secrets when simulating an unconfigured process.
    start.Environment["Database__AutoMigrate"] = auto ?? "";
    start.Environment["Database__AutoMigrateFor"] = approved ?? "";
    if (pgOptions is not null) start.Environment["PGOPTIONS"] = pgOptions;
    if (ci) start.Environment["CI"] = "true";
    else start.Environment.Remove("CI");

    var reportedFailure = false;
    var listening = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    using var process = Process.Start(start)!;
    process.OutputDataReceived += (_, e) =>
    {
        if (e.Data?.Contains("Now listening on:") == true) listening.TrySetResult();
        // Dialogue/exercise seed commands report caught errors on standard output.
        if (failure is not null && e.Data?.Contains(failure) == true) reportedFailure = true;
    };
    process.BeginOutputReadLine();
    var error = process.StandardError.ReadToEndAsync();
    try
    {
        await Task.WhenAny(process.WaitForExitAsync(), listening.Task).WaitAsync(TimeSpan.FromSeconds(60));
    }
    finally
    {
        if (!process.HasExited) process.Kill(entireProcessTree: true);
        await process.WaitForExitAsync();
    }
    var stderr = await error;
    if (failure is not null)
        Check(!listening.Task.IsCompleted && process.ExitCode != 0 && (stderr.Contains(failure) || reportedFailure),
            $"{command ?? "Запуск"}: ожидался отказ до HTTP ({failure})");
    else if (command is null) Check(listening.Task.IsCompleted, "Сайт не запустился");
    else Check(!listening.Task.IsCompleted && process.ExitCode == 0, $"Ошибка команды {command}");
}

// No public fallback in search_path. All fixtures, including migration history, live in a temporary schema.
async Task InSchema(Func<AdamDbContext, string, Task> test)
{
    var schema = "startup_check_" + Guid.NewGuid().ToString("N");
    await using var control = new NpgsqlConnection(original.ConnectionString);
    await control.OpenAsync();
    await using (var create = new NpgsqlCommand($"CREATE SCHEMA \"{schema}\"", control)) await create.ExecuteNonQueryAsync();
    try
    {
        var isolated = new NpgsqlConnectionStringBuilder(original.ConnectionString) { SearchPath = schema }.ConnectionString;
        await using var db = new AdamDbContext(new DbContextOptionsBuilder<AdamDbContext>().UseNpgsql(isolated).Options);
        await test(db, isolated);
    }
    finally
    {
        await using var drop = new NpgsqlCommand($"DROP SCHEMA \"{schema}\" CASCADE", control);
        await drop.ExecuteNonQueryAsync();
    }
}

await Run("", "--migrate-only", failure: "ConnectionStrings__Adam");
var unnamed = new NpgsqlConnectionStringBuilder(original.ConnectionString) { Database = null };
await Run(unnamed.ConnectionString, "--migrate-only", failure: "Host и Database");
var missing = new NpgsqlConnectionStringBuilder(original.ConnectionString)
    { Database = "missing_" + Guid.NewGuid().ToString("N"), SearchPath = "missing_schema" };
await Run(missing.ConnectionString, approved: Target(missing.ConnectionString).ConnectionString, failure: "3D000");
await InSchema(async (db, cs) =>
{
    var target = Target(cs);
    var schema = target.SearchPath!;
    var implicitPath = new NpgsqlConnectionStringBuilder(cs) { SearchPath = null, Options = null };
    // Reproduce a session default without changing any role/database settings or using public.
    var defaults = "-c search_path=" + schema;
    var probe = new NpgsqlConnectionStringBuilder(implicitPath.ConnectionString) { Options = defaults };
    await using var session = new NpgsqlConnection(probe.ConnectionString);
    await session.OpenAsync();
    await using var current = new NpgsqlCommand("SELECT current_schema()::text", session);
    Check(await current.ExecuteScalarAsync() as string == schema, "Не удалось проверить неявный search_path");
    await Run(implicitPath.ConnectionString, approved: Target(implicitPath.ConnectionString).ConnectionString,
        pgOptions: defaults, failure: "одну явную схему");
    target.SearchPath = schema + "_other";
    await Run(implicitPath.ConnectionString, approved: target.ConnectionString,
        pgOptions: defaults, failure: "Автомиграции не разрешены");
    foreach (var path in new[] { schema + ", public", "\"$user\"", "$user" })
    {
        var invalid = new NpgsqlConnectionStringBuilder(cs) { SearchPath = path }.ConnectionString;
        await Run(invalid, approved: Target(invalid).ConnectionString, failure: "одну явную схему");
    }

    // Matching strings still do not prove the effective schema. One is absent; the other is
    // folded to lowercase by PostgreSQL and resolves to our existing temporary schema.
    foreach (var path in new[] { schema + "_missing", schema.ToUpperInvariant() })
    {
        var other = new NpgsqlConnectionStringBuilder(cs) { SearchPath = path }.ConnectionString;
        await Run(other, approved: Target(other).ConnectionString, failure: "Фактическая схема");
    }
    await using var tables = new NpgsqlCommand(
        "SELECT count(*) FROM pg_catalog.pg_class WHERE relnamespace = current_schema()::regnamespace", session);
    Check((long)(await tables.ExecuteScalarAsync())! == 0, "До проверки схемы созданы объекты, включая историю EF");
});
await InSchema(async (db, cs) =>
{
    await Run(cs, "--migrate-only", environment: "Production", ci: true);
    Check(!(await db.Database.GetPendingMigrationsAsync()).Any(), "Явная команда развёртывания не обновила пустую БД");
});
await InSchema(async (db, cs) =>
{
    var approved = Target(cs).ConnectionString;
    await Run(cs, "migration-check", approved: approved);
    await Run(cs, auto: "true", failure: "Database__AutoMigrateFor");
    await Run(cs, approved: "not-a-target", failure: "Database__AutoMigrateFor");
    var multi = new NpgsqlConnectionStringBuilder(cs) { Host = "127.0.0.1,localhost" }.ConnectionString;
    await Run(multi, approved: Target(multi).ConnectionString, failure: "Автомиграции не разрешены");
    var options = new NpgsqlConnectionStringBuilder(cs) { Options = "-c statement_timeout=60000" }.ConnectionString;
    await Run(options, approved: approved, failure: "Автомиграции не разрешены");
    // The local endpoint may be a port forward. No permission is implied by loopback.
    await Run(cs);
    await Run(cs, environment: "Production", auto: "true", approved: approved);
    await Run(cs, auto: "false", approved: approved);
    await Run(cs, ci: true, auto: "true", approved: approved);
    await Run(cs, "dictionary-import", approved: approved, failure: "актуальная схема");
    foreach (var change in new Action<NpgsqlConnectionStringBuilder>[] {
        x => x.Host = x.Host == "localhost" ? "127.0.0.1" : "localhost",
        x => x.Port = x.Port == 5432 ? 5433 : 5432,
        x => x.Database += "_other",
        x => x.SearchPath = "public"
    })
    {
        var other = Target(cs);
        change(other);
        await Run(cs, approved: other.ConnectionString, failure: "Автомиграции не разрешены");
    }
    Check(!(await db.Database.GetAppliedMigrationsAsync()).Any(), "Запуск без согласия на эту БД изменил схему");
    await Task.WhenAll(Run(cs, approved: approved), Run(cs, approved: approved));
    Check(!(await db.Database.GetPendingMigrationsAsync()).Any(), "Параллельный первый запуск оставил миграции");
    await Run(cs, "--migrate-only", environment: "Production");
    Check(!await db.DictionarySenses.AnyAsync() && !await db.Exercises.AnyAsync(), "Импорт не должен запускаться автоматически");
    await Run(cs, "dictionary-import");
    Check(await db.DictionarySenses.AnyAsync(), "Явный импорт в актуальную схему не сработал");
});
await InSchema(async (db, cs) =>
{
    var migrator = db.GetService<IMigrator>();
    await migrator.MigrateAsync("20261005145121_DialogueSessionRevision");
    var id = Guid.NewGuid();
    await db.Database.ExecuteSqlInterpolatedAsync($"""
        INSERT INTO "Exercises" ("Id","Kind","RussianPrompt","OssetianAnswer","AlternativesJson","TokensJson","Explanation","Published","Version")
        VALUES ({id}, 'audio', '', '', '[]', '[]', '', FALSE, 1)
        """);
    var approved = Target(cs).ConnectionString;
    var history = (await db.Database.GetAppliedMigrationsAsync()).ToArray();
    foreach (var command in new[] { "dictionary-import", "reading-seed", "reading-import --replace-library", "dialogue-import", "exercise-seed" })
        await Run(cs, command, approved: approved, failure: "актуальная схема");
    await Run(cs, approved: approved, failure: "AudioPuzzleSteps");
    Check(history.SequenceEqual(await db.Database.GetAppliedMigrationsAsync()), "Импорт или запуск изменил старую схему");
    Check(await db.Exercises.AnyAsync(x => x.Id == id), "Удалён старый аудиопазл");
    await db.Database.ExecuteSqlRawAsync("""UPDATE "Exercises" SET "Kind" = 'translation', "AlternativesJson" = '["а"]'""");
    await Run(cs, "dictionary-import", failure: "актуальная схема");
    await Run(cs, "--migrate-only", failure: "ClearTranslationAlternatives");
    Check(await db.Exercises.AnyAsync(x => x.Id == id && x.AlternativesJson != "[]"), "Импорт удалил альтернативы");
    await db.Database.ExecuteSqlRawAsync("""UPDATE "Exercises" SET "AlternativesJson" = '[]'""");
    await db.Database.ExecuteSqlInterpolatedAsync($"""
        INSERT INTO "ContentRevisions" ("Id","Kind","ContentId","Version","BaseVersion","PayloadJson","Published","EditorId","CreatedAt")
        VALUES ({Guid.NewGuid()}, 'audio', {Guid.NewGuid()}, 1, 0, '', FALSE, {Guid.NewGuid()}, now())
        """);
    await Run(cs, approved: approved, failure: "AudioPuzzleSteps");
    Check(await db.ContentRevisions.AnyAsync() && (await db.Database.GetPendingMigrationsAsync()).Contains("20261008090000_AudioPuzzleSteps"),
        "Блокировка должна срабатывать до изменения схемы или удаления версии");
    await db.Database.ExecuteSqlRawAsync("""UPDATE "ContentRevisions" SET "Kind" = 'translation' WHERE "Kind" = 'audio'""");
    await Run(cs, approved: approved);
    Check(!(await db.Database.GetPendingMigrationsAsync()).Any() && await db.Exercises.AnyAsync(x => x.Id == id),
        "Не выполнено безопасное обновление существующей БД");
    await db.Exercises.Where(x => x.Id == id).ExecuteUpdateAsync(set => set.SetProperty(x => x.Kind, "audio"));
    await Run(cs, approved: approved);
    Check(await db.Exercises.AnyAsync(x => x.Id == id && x.Kind == "audio"), "Повторный запуск затронул новый аудиопазл");
});
Console.WriteLine($"Проверок запуска и миграций: {checks}.");
