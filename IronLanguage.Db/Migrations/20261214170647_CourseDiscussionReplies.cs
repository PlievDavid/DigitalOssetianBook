using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace IronLanguage.Db.Migrations
{
    /// <inheritdoc />
    public partial class CourseDiscussionReplies : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_CourseBlockComments_CourseId_BlockId_Id",
                table: "CourseBlockComments");

            migrationBuilder.AddColumn<Guid>(
                name: "MaterialId",
                table: "CourseBlockComments",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<long>(
                name: "ParentId",
                table: "CourseBlockComments",
                type: "bigint",
                nullable: true);

            // Attribute existing posts to the publication that was current when the message was sent.
            // Using today's snapshot would expose old posts after an exercise was replaced in place.
            migrationBuilder.Sql("""
                UPDATE "CourseBlockComments" AS c
                SET "MaterialId" = (
                    SELECT (block->>'materialId')::uuid
                    FROM (
                        SELECT "SnapshotJson"::jsonb AS snapshot
                        FROM "CourseVersions"
                        WHERE "CourseId" = c."CourseId" AND "PublishedAt" <= c."CreatedAt"
                        ORDER BY "PublishedAt" DESC, "Number" DESC LIMIT 1
                    ) AS published
                    CROSS JOIN LATERAL jsonb_array_elements(snapshot->'modules') AS module
                    CROSS JOIN LATERAL jsonb_array_elements(module->'lessons') AS lesson
                    CROSS JOIN LATERAL jsonb_array_elements(lesson->'blocks') AS block
                    WHERE block->>'id' = c."BlockId"::text
                )
                """);

            migrationBuilder.CreateIndex(
                name: "IX_CourseBlockComments_CourseId_BlockId_MaterialId_ParentId_Id",
                table: "CourseBlockComments",
                columns: new[] { "CourseId", "BlockId", "MaterialId", "ParentId", "Id" });

            migrationBuilder.CreateIndex(
                name: "IX_CourseBlockComments_ParentId",
                table: "CourseBlockComments",
                column: "ParentId");

            migrationBuilder.AddForeignKey(
                name: "FK_CourseBlockComments_CourseBlockComments_ParentId",
                table: "CourseBlockComments",
                column: "ParentId",
                principalTable: "CourseBlockComments",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_CourseBlockComments_CourseBlockComments_ParentId",
                table: "CourseBlockComments");

            migrationBuilder.DropIndex(
                name: "IX_CourseBlockComments_CourseId_BlockId_MaterialId_ParentId_Id",
                table: "CourseBlockComments");

            migrationBuilder.DropIndex(
                name: "IX_CourseBlockComments_ParentId",
                table: "CourseBlockComments");

            migrationBuilder.DropColumn(
                name: "MaterialId",
                table: "CourseBlockComments");

            migrationBuilder.DropColumn(
                name: "ParentId",
                table: "CourseBlockComments");

            migrationBuilder.CreateIndex(
                name: "IX_CourseBlockComments_CourseId_BlockId_Id",
                table: "CourseBlockComments",
                columns: new[] { "CourseId", "BlockId", "Id" });
        }
    }
}
