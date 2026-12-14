using System.Net;
using IronLanguage.Db;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace IronLanguage.Web.Services;

internal static class StartupMigrations
{
    // Do not infer consent for a remote database from the Development launch profile.
    public static async Task ApplyAsync(WebApplication app, string? connection, bool migrateOnly)
    {
        var enabled = app.Configuration.GetValue<bool?>("Database:AutoMigrate");
        if (!migrateOnly && (enabled == false || !string.IsNullOrWhiteSpace(app.Configuration["CI"])
            || (enabled is null && !app.Environment.IsDevelopment())))
            return;

        if (string.IsNullOrWhiteSpace(connection))
            throw new InvalidOperationException("Для миграций явно задайте ConnectionStrings__Adam или ConnectionStrings:Adam в User Secrets.");

        NpgsqlConnectionStringBuilder target;
        try { target = new NpgsqlConnectionStringBuilder(connection); }
        catch (ArgumentException)
        {
            throw new InvalidOperationException("Некорректная строка подключения ConnectionStrings:Adam для PostgreSQL.");
        }

        if (string.IsNullOrWhiteSpace(target.Host) || string.IsNullOrWhiteSpace(target.Database))
            throw new InvalidOperationException("Для миграций укажите Host и Database в ConnectionStrings:Adam.");
        if (!migrateOnly && enabled is null && !IsLocal(target.Host))
            throw new InvalidOperationException("Автомиграции разрешены по умолчанию только для локального PostgreSQL. " +
                "Проверьте выбранную БД и явно задайте Database__AutoMigrate=true или false.");

        await using var scope = app.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AdamDbContext>();
        var ct = app.Lifetime.ApplicationStopping;
        // An incorrect database name must not create another database.
        await db.Database.OpenConnectionAsync(ct);
        // EF's history table lock cannot cover our preflight or the first creation of that table.
        // Keep the same PostgreSQL session open until EF has finished all migration transactions.
        const string key = "hashtext('IronLanguage'), hashtext('StartupMigrations')";
        await db.Database.ExecuteSqlRawAsync("SELECT pg_advisory_lock(" + key + ")", ct);
        try
        {
            var pending = (await db.Database.GetPendingMigrationsAsync(ct)).ToHashSet();
            if (pending.Count == 0) return;

            await CheckLegacyData(db, pending, ct);
            await db.Database.MigrateAsync(ct);
            app.Logger.LogInformation("Схема базы данных обновлена.");
        }
        finally
        {
            await db.Database.ExecuteSqlRawAsync("SELECT pg_advisory_unlock(" + key + ")", CancellationToken.None);
        }
    }

    private static bool IsLocal(string host) =>
        host.Equals("localhost", StringComparison.OrdinalIgnoreCase) ||
        (!host.Contains(',') && IPAddress.TryParse(host, out var address) && IPAddress.IsLoopback(address));

    private static async Task CheckLegacyData(AdamDbContext db, HashSet<string> pending, CancellationToken ct)
    {
        if (pending.Contains("20260929183601_InitialCreate")) return;
        const string manual = "Сделайте резервную копию, проверьте SQL и примените миграции вручную по docs/DEVELOPMENT.md.";
        if (pending.Contains("20261008090000_AudioPuzzleSteps") &&
            (await db.Exercises.AnyAsync(x => x.Kind == "audio", ct) ||
             (!pending.Contains("20260929205058_EditorVersions") &&
              await db.ContentRevisions.AnyAsync(x => x.Kind == "audio", ct))))
            throw new InvalidOperationException("AudioPuzzleSteps удалит старые аудиопазлы, их версии и попытки. " + manual);

        if (pending.Contains("20261023090000_ClearTranslationAlternatives") &&
            await db.Exercises.AnyAsync(x => x.Kind == "translation" && x.AlternativesJson != "[]", ct))
            throw new InvalidOperationException("ClearTranslationAlternatives сотрёт альтернативные ответы в заданиях. " + manual);
    }
}
