using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace IronLanguage.Db.Migrations;

[DbContext(typeof(AdamDbContext))]
[Migration("20261209120000_ExerciseIllustrationGallery")]
public sealed class ExerciseIllustrationGallery : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        foreach (var table in new[] { "Exercises", "Attempts" })
        {
            migrationBuilder.AddColumn<string>(
                name: "IllustrationsJson", table: table, type: "text", nullable: false, defaultValue: "[]");

            // Only early PR checkouts had this column. Keep their references, never delete files here.
            // Operators move the old files out of wwwroot before serving requests (see README).
            migrationBuilder.Sql($$"""
                DO $migration$
                BEGIN
                    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema()
                        AND table_name = '{{table}}' AND column_name = 'IllustrationPath') THEN
                        UPDATE "{{table}}"
                        SET "IllustrationsJson" = jsonb_build_array(jsonb_build_object(
                            'file', regexp_replace(regexp_replace("IllustrationPath", '^.*/', ''), '[.]jpeg$', '.jpg')))::text
                        WHERE "IllustrationPath" IS NOT NULL AND "IllustrationPath" <> '';
                        ALTER TABLE "{{table}}" DROP COLUMN "IllustrationPath";
                    END IF;
                END $migration$;
                """);
        }
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropColumn(name: "IllustrationsJson", table: "Exercises");
        migrationBuilder.DropColumn(name: "IllustrationsJson", table: "Attempts");
    }
}
