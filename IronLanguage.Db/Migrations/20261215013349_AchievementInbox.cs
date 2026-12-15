using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace IronLanguage.Db.Migrations
{
    /// <inheritdoc />
    public partial class AchievementInbox : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateSequence(
                name: "AchievementNoticeIds");

            migrationBuilder.AddColumn<long>(
                name: "NoticeId",
                table: "Achievements",
                type: "bigint",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "ReadAt",
                table: "Achievements",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "AchievementStates",
                columns: table => new
                {
                    UserId = table.Column<Guid>(type: "uuid", nullable: false),
                    CountersJson = table.Column<string>(type: "text", nullable: false),
                    Pending = table.Column<int>(type: "integer", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_AchievementStates", x => x.UserId);
                    table.ForeignKey(
                        name: "FK_AchievementStates_Users_UserId",
                        column: x => x.UserId,
                        principalTable: "Users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Achievements_NoticeId",
                table: "Achievements",
                column: "NoticeId",
                unique: true,
                filter: "\"NoticeId\" IS NOT NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "AchievementStates");

            migrationBuilder.DropIndex(
                name: "IX_Achievements_NoticeId",
                table: "Achievements");

            migrationBuilder.DropColumn(
                name: "NoticeId",
                table: "Achievements");

            migrationBuilder.DropColumn(
                name: "ReadAt",
                table: "Achievements");

            migrationBuilder.DropSequence(
                name: "AchievementNoticeIds");
        }
    }
}
