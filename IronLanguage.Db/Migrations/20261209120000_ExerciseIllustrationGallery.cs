using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace IronLanguage.Db.Migrations;

// Одиночная иллюстрация задания заменена галереей: файл, подпись, альтернативный текст и выравнивание.
[DbContext(typeof(AdamDbContext))]
[Migration("20261209120000_ExerciseIllustrationGallery")]
public sealed class ExerciseIllustrationGallery : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<string>(
            name: "IllustrationsJson",
            table: "Exercises",
            type: "text",
            nullable: false,
            defaultValue: "[]");

        migrationBuilder.AddColumn<string>(
            name: "IllustrationsJson",
            table: "Attempts",
            type: "text",
            nullable: false,
            defaultValue: "[]");

        // Иллюстрации ещё не публиковались, поэтому старый одиночный путь не переносим.
        migrationBuilder.DropColumn(name: "IllustrationPath", table: "Exercises");
        migrationBuilder.DropColumn(name: "IllustrationPath", table: "Attempts");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropColumn(name: "IllustrationsJson", table: "Exercises");
        migrationBuilder.DropColumn(name: "IllustrationsJson", table: "Attempts");

        migrationBuilder.AddColumn<string>(
            name: "IllustrationPath",
            table: "Exercises",
            type: "text",
            nullable: true);

        migrationBuilder.AddColumn<string>(
            name: "IllustrationPath",
            table: "Attempts",
            type: "text",
            nullable: true);
    }
}
