using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace IronLanguage.Db.Migrations;

[DbContext(typeof(AdamDbContext))]
[Migration("20261205150000_CourseWordMaterialAccess")]
public sealed class CourseWordMaterialAccess : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder) => migrationBuilder.Sql("""
        INSERT INTO "CourseMaterialAccesses" ("Kind", "MaterialId", "OwnerId", "InCatalog", "Shared", "Blocked")
        SELECT 'word', w."Id", r."EditorId", TRUE, FALSE, FALSE
        FROM "Words" w
        JOIN LATERAL (
            SELECT "EditorId" FROM "ContentRevisions"
            WHERE "Kind" = 'word' AND "ContentId" = w."Id" AND "Published"
            ORDER BY "PublishedAt", "Id" LIMIT 1
        ) r ON TRUE
        JOIN "Users" u ON u."Id" = r."EditorId"
        ON CONFLICT ("Kind", "MaterialId") DO NOTHING;
        """);

    protected override void Down(MigrationBuilder migrationBuilder) { }
}
