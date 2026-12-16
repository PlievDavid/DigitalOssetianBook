using IronLanguage.Db;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace IronLanguage.Web.Services;

internal enum MigrationMode { Startup, MigrateOnly, RequireCurrent }

internal static class StartupMigrations
{
    public static async Task RunAsync(WebApplication app, string? connection, MigrationMode mode)
    {
        string? approvedSchema = null;
        if (mode == MigrationMode.Startup)
        {
            if (!app.Environment.IsDevelopment() || !string.IsNullOrWhiteSpace(app.Configuration["CI"]))
                return;
            var enabled = app.Configuration.GetValue<bool?>("Database:AutoMigrate");
            var approved = app.Configuration["Database:AutoMigrateFor"];
            if (enabled == false || (enabled is null && string.IsNullOrWhiteSpace(approved)))
                return;

            // Even localhost can be a tunnel. Never infer approval from the connection itself.
            var target = ParseTarget(connection, "ConnectionStrings__Adam");
            var allowed = ParseTarget(approved, "Database__AutoMigrateFor");
            approvedSchema = allowed.SearchPath;
            if (string.IsNullOrWhiteSpace(approvedSchema) || approvedSchema.Contains(',') ||
                approvedSchema.Contains('"') || approvedSchema == "$user")
                throw new InvalidOperationException("Укажите одну явную схему без кавычек в Search Path " +
                    "для Database__AutoMigrateFor и ConnectionStrings__Adam.");
            if (target.Host!.Contains(',') || target.Host != allowed.Host || target.Port != allowed.Port ||
                target.Database != allowed.Database || target.SearchPath != approvedSchema ||
                !string.IsNullOrWhiteSpace(target.Options) || !string.IsNullOrWhiteSpace(allowed.Options))
                throw new InvalidOperationException("Автомиграции не разрешены для этого подключения. " +
                    "Сверьте Host, Port, Database и Search Path с Database__AutoMigrateFor. " +
                    "Для нескольких хостов или Options используйте --migrate-only после проверки БД.");
        }
        else
            ParseTarget(connection, "ConnectionStrings__Adam");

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
            // A name in search_path need not resolve: PostgreSQL skips missing/inaccessible schemas.
            // Check the same session that will read EF history and run DDL, even on a fresh database.
            if (approvedSchema is not null)
            {
                await using var command = db.Database.GetDbConnection().CreateCommand();
                command.CommandText = "SELECT pg_catalog.current_schema()::text";
                if (await command.ExecuteScalarAsync(ct) is not string schema || schema != approvedSchema)
                    throw new InvalidOperationException("Фактическая схема PostgreSQL не совпадает с разрешённой. " +
                        "Проверьте Search Path, наличие схемы и права на неё. Автомиграции не выполнены.");
            }

            var pending = (await db.Database.GetPendingMigrationsAsync(ct)).ToHashSet();
            if (pending.Count == 0) return;

            if (mode == MigrationMode.RequireCurrent)
                throw new InvalidOperationException("Для импорта нужна актуальная схема. " +
                    "Проверьте выбранную БД и примените миграции отдельно через --migrate-only.");

            await CheckLegacyData(db, pending, ct);
            await db.Database.MigrateAsync(ct);
            app.Logger.LogInformation("Схема базы данных обновлена.");
        }
        finally
        {
            await db.Database.ExecuteSqlRawAsync("SELECT pg_advisory_unlock(" + key + ")", CancellationToken.None);
        }
    }

    private static NpgsqlConnectionStringBuilder ParseTarget(string? value, string setting)
    {
        NpgsqlConnectionStringBuilder target;
        try { target = new NpgsqlConnectionStringBuilder(value ?? ""); }
        catch (Exception ex) when (ex is ArgumentException or FormatException or OverflowException)
        {
            throw new InvalidOperationException($"Некорректная настройка {setting} для PostgreSQL.");
        }
        if (string.IsNullOrWhiteSpace(target.Host) || string.IsNullOrWhiteSpace(target.Database))
            throw new InvalidOperationException($"Укажите Host и Database в {setting}.");
        return target;
    }

    private static async Task CheckLegacyData(AdamDbContext db, HashSet<string> pending, CancellationToken ct)
    {
        if (pending.Contains("20260929183601_InitialCreate")) return;
        const string manual = "Сделайте резервную копию, проверьте SQL и примените миграции вручную по docs/startup-migrations.md.";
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
