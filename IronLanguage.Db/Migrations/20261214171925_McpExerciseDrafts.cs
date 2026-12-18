using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace IronLanguage.Db.Migrations
{
    /// <inheritdoc />
    public partial class McpExerciseDrafts : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "McpReviewNonce",
                table: "ContentRevisions",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "McpCreatorId",
                table: "Exercises",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "McpReviewNonce",
                table: "Exercises",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "McpReviewedAt",
                table: "Exercises",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "McpEditorKeys",
                columns: table => new
                {
                    EditorId = table.Column<Guid>(type: "uuid", nullable: false),
                    Digest = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    SecurityStamp = table.Column<string>(type: "text", nullable: false),
                    ExpiresAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_McpEditorKeys", x => x.EditorId);
                    table.ForeignKey(
                        name: "FK_McpEditorKeys_Users_EditorId",
                        column: x => x.EditorId,
                        principalTable: "Users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.AddCheckConstraint(
                name: "CK_Exercises_McpReview",
                table: "Exercises",
                sql: "(\"McpCreatorId\" IS NULL AND \"McpReviewNonce\" IS NULL AND \"McpReviewedAt\" IS NULL) OR\n(\"McpCreatorId\" IS NOT NULL AND \"Kind\" IN ('translation', 'choice') AND\n    ((NOT \"Published\" AND \"McpReviewNonce\" IS NOT NULL AND \"McpReviewedAt\" IS NULL)\n     OR (\"Published\" AND \"McpReviewNonce\" IS NULL AND \"McpReviewedAt\" IS NOT NULL)))");

            migrationBuilder.CreateIndex(
                name: "IX_McpEditorKeys_Digest",
                table: "McpEditorKeys",
                column: "Digest",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "McpEditorKeys");

            migrationBuilder.DropCheckConstraint(
                name: "CK_Exercises_McpReview",
                table: "Exercises");

            migrationBuilder.DropColumn(
                name: "McpReviewNonce",
                table: "ContentRevisions");

            migrationBuilder.DropColumn(
                name: "McpCreatorId",
                table: "Exercises");

            migrationBuilder.DropColumn(
                name: "McpReviewNonce",
                table: "Exercises");

            migrationBuilder.DropColumn(
                name: "McpReviewedAt",
                table: "Exercises");
        }
    }
}
