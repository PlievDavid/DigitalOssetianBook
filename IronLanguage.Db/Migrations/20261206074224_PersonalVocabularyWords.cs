using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace IronLanguage.Db.Migrations
{
    /// <inheritdoc />
    public partial class PersonalVocabularyWords : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "PersonalOwnerId",
                table: "Words",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_Words_PersonalOwnerId",
                table: "Words",
                column: "PersonalOwnerId");

            migrationBuilder.AddCheckConstraint(
                name: "CK_Words_PersonalUnpublished",
                table: "Words",
                sql: "\"PersonalOwnerId\" IS NULL OR NOT \"Published\"");

            migrationBuilder.AddForeignKey(
                name: "FK_Words_Users_PersonalOwnerId",
                table: "Words",
                column: "PersonalOwnerId",
                principalTable: "Users",
                principalColumn: "Id",
                onDelete: ReferentialAction.Cascade);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // Private entries must not become editor drafts after rollback.
            migrationBuilder.Sql("""DELETE FROM "Words" WHERE "PersonalOwnerId" IS NOT NULL""");

            migrationBuilder.DropForeignKey(
                name: "FK_Words_Users_PersonalOwnerId",
                table: "Words");

            migrationBuilder.DropIndex(
                name: "IX_Words_PersonalOwnerId",
                table: "Words");

            migrationBuilder.DropCheckConstraint(
                name: "CK_Words_PersonalUnpublished",
                table: "Words");

            migrationBuilder.DropColumn(
                name: "PersonalOwnerId",
                table: "Words");
        }
    }
}
