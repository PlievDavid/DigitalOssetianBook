using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace IronLanguage.Db.Migrations
{
    /// <inheritdoc />
    public partial class CourseReviews : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "Hidden",
                table: "CourseRatings",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<Guid>(
                name: "ReviewId",
                table: "CourseRatings",
                type: "uuid",
                nullable: false,
                defaultValueSql: "gen_random_uuid()");

            migrationBuilder.AddColumn<string>(
                name: "Text",
                table: "CourseRatings",
                type: "character varying(1000)",
                maxLength: 1000,
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "UpdatedAt",
                table: "CourseRatings",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "Withdrawn",
                table: "CourseRatings",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.CreateIndex(
                name: "IX_CourseRatings_CourseId_Hidden_UpdatedAt_ReviewId",
                table: "CourseRatings",
                columns: new[] { "CourseId", "Hidden", "UpdatedAt", "ReviewId" },
                descending: new[] { false, false, true, false });

            migrationBuilder.CreateIndex(
                name: "IX_CourseRatings_ReviewId",
                table: "CourseRatings",
                column: "ReviewId",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_CourseRatings_CourseId_Hidden_UpdatedAt_ReviewId",
                table: "CourseRatings");

            migrationBuilder.DropIndex(
                name: "IX_CourseRatings_ReviewId",
                table: "CourseRatings");

            migrationBuilder.DropColumn(
                name: "Hidden",
                table: "CourseRatings");

            migrationBuilder.DropColumn(
                name: "ReviewId",
                table: "CourseRatings");

            migrationBuilder.DropColumn(
                name: "Text",
                table: "CourseRatings");

            migrationBuilder.DropColumn(
                name: "UpdatedAt",
                table: "CourseRatings");

            migrationBuilder.DropColumn(
                name: "Withdrawn",
                table: "CourseRatings");
        }
    }
}
