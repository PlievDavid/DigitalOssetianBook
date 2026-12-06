using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace IronLanguage.Db.Migrations;

[DbContext(typeof(AdamDbContext))]
[Migration("20261130120000_PreserveGroupingCatalogAccess")]
public sealed class PreserveGroupingCatalogAccess : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            UPDATE "CourseMaterialAccesses" AS access
            SET "InCatalog" = TRUE
            FROM "Groupings" AS grouping
            WHERE access."Kind" = 'grouping' AND access."MaterialId" = grouping."Id"
                AND grouping."Published" AND NOT access."Blocked"
            """);
    }
}
