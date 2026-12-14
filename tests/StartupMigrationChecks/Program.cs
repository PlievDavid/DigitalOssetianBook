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

async Task Run(string connection, string? command = null, string environment = "Development",
    string? auto = null, bool ci = false, string? failure = null)
{
    var start = new ProcessStartInfo("dotnet")
    {
        WorkingDirectory = webRoot, UseShellExecute = false, RedirectStandardOutput = true, RedirectStandardError = true
    };
    start.ArgumentList.Add(dll);
    if (command is not null) start.ArgumentList.Add(command);
    start.Environment["ConnectionStrings__Adam"] = connection;
    start.Environment["DOTNET_ENVIRONMENT"] = start.Environment["ASPNETCORE_ENVIRONMENT"] = environment;
    start.Environment["ASPNETCORE_URLS"] = "http://127.0.0.1:0";
    start.Environment["DataProtection__KeysDirectory"] = Path.GetFullPath(".run-local/migration-checks/keys");
    start.Environment["Logging__LogLevel__Microsoft.Hosting.Lifetime"] = "Information";
    if (auto is null) start.Environment.Remove("Database__AutoMigrate");
    else start.Environment["Database__AutoMigrate"] = auto;
    if (ci) start.Environment["CI"] = "true";
    else start.Environment.Remove("CI");

    var listening = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    using var process = Process.Start(start)!;
    process.OutputDataReceived += (_, e) =>
    {
        if (e.Data?.Contains("Now listening on:") == true) listening.TrySetResult();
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
        Check(!listening.Task.IsCompleted && process.ExitCode != 0 && stderr.Contains(failure),
            $"Запуск должен остановиться до HTTP: {failure}");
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
await Run("Host=localhost", failure: "Host и Database");
await Run("Host=remote.invalid;Database=test", failure: "локального PostgreSQL");
await Run("Host=127.0.0.1,remote.invalid;Database=test", failure: "локального PostgreSQL");
var missing = new NpgsqlConnectionStringBuilder(original.ConnectionString) { Database = "missing_" + Guid.NewGuid().ToString("N") };
await Run(missing.ConnectionString, failure: "3D000");
await InSchema(async (db, cs) =>
{
    await Run(cs, "--migrate-only", environment: "Production", ci: true);
    Check(!(await db.Database.GetPendingMigrationsAsync()).Any(), "Явная команда развёртывания не обновила пустую БД");
});
await InSchema(async (db, cs) =>
{
    await Run(cs, "migration-check");
    await Run(cs, environment: "Production");
    await Run(cs, auto: "false");
    await Run(cs, ci: true);
    await Run(cs, ci: true, auto: "true");
    Check(!(await db.Database.GetAppliedMigrationsAsync()).Any(), "Проверка или отключённый запуск изменили схему");
    await Task.WhenAll(Run(cs), Run(cs));
    Check(!(await db.Database.GetPendingMigrationsAsync()).Any(), "Параллельный первый запуск оставил миграции");
    await Run(cs, "--migrate-only", environment: "Production");
    Check(!await db.DictionarySenses.AnyAsync() && !await db.Exercises.AnyAsync(), "Импорт не должен запускаться автоматически");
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
    await Run(cs, failure: "AudioPuzzleSteps");
    Check(await db.Exercises.AnyAsync(x => x.Id == id), "Удалён старый аудиопазл");
    await db.Database.ExecuteSqlRawAsync("""UPDATE "Exercises" SET "Kind" = 'translation', "AlternativesJson" = '["а"]'""");
    await Run(cs, "--migrate-only", failure: "ClearTranslationAlternatives");
    await db.Database.ExecuteSqlRawAsync("""UPDATE "Exercises" SET "AlternativesJson" = '[]'""");
    await db.Database.ExecuteSqlInterpolatedAsync($"""
        INSERT INTO "ContentRevisions" ("Id","Kind","ContentId","Version","BaseVersion","PayloadJson","Published","EditorId","CreatedAt")
        VALUES ({Guid.NewGuid()}, 'audio', {Guid.NewGuid()}, 1, 0, '', FALSE, {Guid.NewGuid()}, now())
        """);
    await Run(cs, auto: "true", environment: "Production", failure: "AudioPuzzleSteps");
    Check(await db.ContentRevisions.AnyAsync() && (await db.Database.GetPendingMigrationsAsync()).Contains("20261008090000_AudioPuzzleSteps"),
        "Блокировка должна срабатывать до изменения схемы или удаления версии");
    await db.Database.ExecuteSqlRawAsync("""UPDATE "ContentRevisions" SET "Kind" = 'translation' WHERE "Kind" = 'audio'""");
    await Run(cs);
    Check(!(await db.Database.GetPendingMigrationsAsync()).Any() && await db.Exercises.AnyAsync(x => x.Id == id),
        "Не выполнено безопасное обновление существующей БД");
    await db.Exercises.Where(x => x.Id == id).ExecuteUpdateAsync(set => set.SetProperty(x => x.Kind, "audio"));
    await Run(cs);
    Check(await db.Exercises.AnyAsync(x => x.Id == id && x.Kind == "audio"), "Повторный запуск затронул новый аудиопазл");
});
Console.WriteLine($"Проверок запуска и миграций: {checks}.");
