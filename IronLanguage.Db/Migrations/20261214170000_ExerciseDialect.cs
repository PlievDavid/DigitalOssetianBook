using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace IronLanguage.Db.Migrations;

[DbContext(typeof(AdamDbContext))]
[Migration("20261214170000_ExerciseDialect")]
public sealed class ExerciseDialect : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<string>("Dialect", "CourseMaterialAccesses", type: "text", nullable: true);
        migrationBuilder.AddColumn<string>("Dialect", "ContentRevisions", type: "text", nullable: true);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropColumn("Dialect", "CourseMaterialAccesses");
        migrationBuilder.DropColumn("Dialect", "ContentRevisions");
    }
}
