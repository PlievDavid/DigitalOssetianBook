using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;

namespace IronLanguage.Db;

public sealed class AdamDbContext(DbContextOptions<AdamDbContext> options) : IdentityDbContext<UserAccount, IdentityRole<Guid>, Guid>(options)
{
    public DbSet<WordEntry> Words => Set<WordEntry>();
    public DbSet<DictionarySense> DictionarySenses => Set<DictionarySense>();
    public DbSet<DictionaryForm> DictionaryForms => Set<DictionaryForm>();
    public DbSet<McpEditorKey> McpEditorKeys => Set<McpEditorKey>();
    public DbSet<Exercise> Exercises => Set<Exercise>();
    public DbSet<Book> Books => Set<Book>();
    public DbSet<BookChapter> Chapters => Set<BookChapter>();
    public DbSet<SavedWord> SavedWords => Set<SavedWord>();
    public DbSet<WordReviewState> WordReviewStates => Set<WordReviewState>();
    public DbSet<WordReviewSettings> WordReviewSettings => Set<WordReviewSettings>();
    public DbSet<WordReviewSession> WordReviewSessions => Set<WordReviewSession>();
    public DbSet<WordReviewReward> WordReviewRewards => Set<WordReviewReward>();
    public DbSet<WordReviewMastery> WordReviewMasteries => Set<WordReviewMastery>();
    public DbSet<ExerciseAttempt> Attempts => Set<ExerciseAttempt>();
    public DbSet<ReadingPosition> ReadingPositions => Set<ReadingPosition>();
    public DbSet<DailyActivity> DailyActivities => Set<DailyActivity>();
    public DbSet<ExerciseReward> ExerciseRewards => Set<ExerciseReward>();
    public DbSet<Achievement> Achievements => Set<Achievement>();
    // Request-scoped signal only. Regularity awards are written inside the learner's
    // transaction, before other achievements are confirmed by the same scope.
    internal int NewActivityAwards { get; set; }
    public DbSet<AchievementState> AchievementStates => Set<AchievementState>();
    public DbSet<ContentRevision> ContentRevisions => Set<ContentRevision>();
    public DbSet<Dialogue> Dialogues => Set<Dialogue>();
    public DbSet<Matching> Matchings => Set<Matching>();
    public DbSet<PictureMatching> PictureMatchings => Set<PictureMatching>();
    public DbSet<Grammar> Grammars => Set<Grammar>();
    public DbSet<Grouping> Groupings => Set<Grouping>();
    public DbSet<DialogueSession> DialogueSessions => Set<DialogueSession>();
    public DbSet<DialogueReward> DialogueRewards => Set<DialogueReward>();
    public DbSet<CrosswordSolvedWord> CrosswordSolvedWords => Set<CrosswordSolvedWord>();
    public DbSet<WordleGame> WordleGames => Set<WordleGame>();
    public DbSet<CourseRating> CourseRatings => Set<CourseRating>();
    public DbSet<LessonRun> LessonRuns => Set<LessonRun>();
    public DbSet<Course> Courses => Set<Course>();
    public DbSet<LibraryLesson> LibraryLessons => Set<LibraryLesson>();
    public DbSet<CourseVersion> CourseVersions => Set<CourseVersion>();
    public DbSet<CourseEnrollment> CourseEnrollments => Set<CourseEnrollment>();
    public DbSet<CourseLessonSession> CourseLessonSessions => Set<CourseLessonSession>();
    public DbSet<CourseMaterialAccess> CourseMaterialAccesses => Set<CourseMaterialAccess>();
    public DbSet<CoursePracticeRun> CoursePracticeRuns => Set<CoursePracticeRun>();
    public DbSet<CourseBlockActivity> CourseBlockActivities => Set<CourseBlockActivity>();
    public DbSet<CourseBlockComment> CourseBlockComments => Set<CourseBlockComment>();

    public DbSet<SupportReport> SupportReports => Set<SupportReport>();
    public DbSet<SupportReply> SupportReplies => Set<SupportReply>();
    public DbSet<AdminAudit> AdminAudits => Set<AdminAudit>();
    public DbSet<DailyMetric> DailyMetrics => Set<DailyMetric>();
    public DbSet<AnalyticsState> AnalyticsStates => Set<AnalyticsState>();

    protected override void OnModelCreating(ModelBuilder model)
    {
        base.OnModelCreating(model);
        model.Entity<McpEditorKey>().HasKey(x => x.EditorId);
        model.Entity<McpEditorKey>().HasOne<UserAccount>().WithMany().HasForeignKey(x => x.EditorId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<McpEditorKey>().HasIndex(x => x.Digest).IsUnique();
        model.Entity<McpEditorKey>().Property(x => x.Digest).HasMaxLength(64);
        model.Entity<Exercise>().Property(x => x.McpReviewNonce).IsConcurrencyToken();
        model.Entity<ContentRevision>().Property(x => x.McpReviewNonce).IsConcurrencyToken();
        model.Entity<Exercise>().ToTable(t => t.HasCheckConstraint("CK_Exercises_McpReview", """
            ("McpCreatorId" IS NULL AND "McpReviewNonce" IS NULL AND "McpReviewedAt" IS NULL) OR
            ("McpCreatorId" IS NOT NULL AND "Kind" IN ('translation', 'choice') AND
                ((NOT "Published" AND "McpReviewNonce" IS NOT NULL AND "McpReviewedAt" IS NULL)
                 OR ("Published" AND "McpReviewNonce" IS NULL AND "McpReviewedAt" IS NOT NULL)))
            """));

        model.Entity<SupportReport>().HasOne<UserAccount>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<SupportReport>().HasIndex(x => new { x.UserId, x.RequestId }).IsUnique();
        model.Entity<SupportReport>().HasIndex(x => new { x.UserId, x.CreatedAt, x.Id });
        model.Entity<SupportReport>().HasIndex(x => new { x.CreatedAt, x.Id });
        model.Entity<SupportReply>().HasOne<SupportReport>().WithMany(x => x.Replies).HasForeignKey(x => x.ReportId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<SupportReply>().HasOne<UserAccount>().WithMany().HasForeignKey(x => x.AdminId).OnDelete(DeleteBehavior.SetNull);
        model.Entity<SupportReply>().HasIndex(x => new { x.ReportId, x.AdminId, x.RequestId }).IsUnique();

        model.Entity<WordReviewState>().HasKey(x => new { x.UserId, x.WordId, x.Reverse });
        model.Entity<WordReviewState>().HasOne<SavedWord>().WithMany().HasForeignKey(x => new { x.UserId, x.WordId }).OnDelete(DeleteBehavior.Cascade);
        model.Entity<WordReviewState>().HasIndex(x => new { x.UserId, x.DueAt });
        model.Entity<WordReviewSettings>().HasKey(x => x.UserId);
        model.Entity<WordReviewSettings>().HasOne<UserAccount>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<WordReviewSession>().HasKey(x => x.UserId);
        model.Entity<WordReviewSession>().HasIndex(x => x.Id).IsUnique();
        model.Entity<WordReviewSession>().HasOne<UserAccount>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<WordReviewReward>().HasKey(x => new { x.UserId, x.Day, x.WordId });
        model.Entity<WordReviewReward>().HasOne<UserAccount>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<WordReviewMastery>().HasKey(x => new { x.UserId, x.WordId });
        model.Entity<WordReviewMastery>().HasIndex(x => new { x.UserId, x.Day });
        model.Entity<WordReviewMastery>().HasOne<UserAccount>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<CourseMaterialAccess>().HasKey(x => new { x.Kind, x.MaterialId });
        model.Entity<CoursePracticeRun>().HasOne<UserAccount>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<CoursePracticeRun>().HasOne<CourseLessonSession>().WithMany().HasForeignKey(x => x.SessionId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<CourseBlockComment>().Property(x => x.Text).HasMaxLength(CourseBlockComment.MaxLength);
        model.Entity<CourseBlockComment>().HasIndex(x => new { x.CourseId, x.BlockId, x.MaterialId, x.ParentId, x.Id });
        model.Entity<CourseBlockComment>().HasOne<CourseBlockComment>().WithMany().HasForeignKey(x => x.ParentId).OnDelete(DeleteBehavior.SetNull);
        model.Entity<CourseBlockComment>().HasOne<Course>().WithMany().HasForeignKey(x => x.CourseId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<CourseBlockComment>().HasOne<UserAccount>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<CourseBlockActivity>().HasKey(x => new { x.UserId, x.VersionId, x.BlockId, x.Key });
        model.Entity<CourseBlockActivity>().HasIndex(x => new { x.CourseId, x.At });
        model.Entity<CourseBlockActivity>().HasOne<UserAccount>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<CourseMaterialAccess>().HasOne<UserAccount>().WithMany().HasForeignKey(x => x.OwnerId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<LibraryLesson>().HasOne<UserAccount>().WithMany().HasForeignKey(x => x.OwnerId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<LibraryLesson>().HasIndex(x => new { x.OwnerId, x.SourceCourseId, x.SourceLessonId, x.SourceStamp }).IsUnique();
        model.Entity<CourseLessonSession>().HasIndex(x => new { x.UserId, x.VersionId, x.LessonId }).IsUnique().HasFilter("\"CompletedAt\" IS NULL");
        model.Entity<CourseLessonSession>().HasOne<UserAccount>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<CourseLessonSession>().HasOne<CourseVersion>().WithMany().HasForeignKey(x => new { x.VersionId, x.CourseId })
            .HasPrincipalKey(x => new { x.Id, x.CourseId }).OnDelete(DeleteBehavior.Restrict);
        model.Entity<Course>().HasOne<UserAccount>().WithMany().HasForeignKey(x => x.OwnerId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<Course>().HasOne<CourseVersion>().WithMany().HasForeignKey(x => new { x.PublishedVersionId, x.Id })
            .HasPrincipalKey(x => new { x.Id, x.CourseId }).OnDelete(DeleteBehavior.Restrict);
        model.Entity<CourseVersion>().HasOne<Course>().WithMany().HasForeignKey(x => x.CourseId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<CourseVersion>().HasIndex(x => new { x.CourseId, x.Number }).IsUnique();
        model.Entity<CourseVersion>().HasIndex(x => new { x.CourseId, x.SourceDraftStamp }).IsUnique();
        model.Entity<CourseEnrollment>().HasIndex(x => new { x.UserId, x.CourseId }).IsUnique();
        model.Entity<CourseEnrollment>().HasOne<UserAccount>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Restrict);
        model.Entity<CourseEnrollment>().HasOne<CourseVersion>().WithMany().HasForeignKey(x => new { x.VersionId, x.CourseId })
            .HasPrincipalKey(x => new { x.Id, x.CourseId }).OnDelete(DeleteBehavior.Restrict);
        model.Entity<UserAccount>().ToTable("Users");
        model.Entity<AdminAudit>().HasIndex(x => x.CreatedAt);
        model.Entity<DailyMetric>().HasKey(x => new { x.Day, x.Section, x.Event });
        model.Entity<AnalyticsState>().HasKey(x => x.Id);
        model.Entity<CourseRating>().HasKey(x => new { x.CourseId, x.UserId });
        model.Entity<CourseRating>().Property(x => x.Text).HasMaxLength(CourseRating.TextLimit);
        model.Entity<CourseRating>().Property(x => x.ReviewId).HasDefaultValueSql("gen_random_uuid()");
        model.Entity<CourseRating>().HasIndex(x => x.ReviewId).IsUnique();
        model.Entity<CourseRating>().HasIndex(x => new { x.CourseId, x.Hidden, x.UpdatedAt, x.ReviewId }).IsDescending(false, false, true, false);
        model.Entity<CourseRating>().HasOne<UserAccount>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<CourseRating>().ToTable(t => t.HasCheckConstraint("CK_CourseRatings_Score", "\"Score\" >= 1 AND \"Score\" <= 5"));
        model.Entity<WordleGame>().HasKey(x => new { x.UserId, x.Day });
        model.Entity<WordleGame>().HasOne<UserAccount>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<WordleGame>().Property(x => x.ExpectedWord).HasMaxLength(5);
        model.Entity<WordleGame>().Property(x => x.Russian).HasMaxLength(250);
        model.Entity<WordleGame>().Property(x => x.GuessesJson).HasMaxLength(1024);
        model.Entity<CrosswordSolvedWord>().HasKey(x => new { x.UserId, x.LevelId, x.Version, x.WordId });
        model.Entity<CrosswordSolvedWord>().HasOne<UserAccount>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<UserAccount>().HasIndex(x => x.Email).IsUnique();
        model.Entity<UserAccount>().Property(x => x.AvatarJson).HasMaxLength(2048);
        model.Entity<UserAccount>().Property(x => x.PublicName).HasMaxLength(100);
        model.Entity<LessonRun>().HasIndex(x => new { x.UserId, x.LessonId }).IsUnique().HasFilter("\"CompletedAt\" IS NULL");
        model.Entity<WordEntry>().HasOne<UserAccount>().WithMany().HasForeignKey(x => x.PersonalOwnerId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<WordEntry>().ToTable(table => table.HasCheckConstraint("CK_Words_PersonalUnpublished",
            "\"PersonalOwnerId\" IS NULL OR NOT \"Published\""));
        model.Entity<WordEntry>().HasIndex(x => x.Ossetian);
        model.Entity<WordEntry>().HasIndex(x => x.DictionarySenseId).IsUnique();
        model.Entity<DictionarySense>().HasIndex(x => new { x.SourceRow, x.SourceColumn });
        model.Entity<DictionaryForm>().HasKey(x => new { x.SenseId, x.SearchKey });
        model.Entity<DictionaryForm>().HasIndex(x => x.SearchKey);
        model.Entity<DictionaryForm>().HasOne(x => x.Sense).WithMany().HasForeignKey(x => x.SenseId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<BookChapter>().HasIndex(x => new { x.BookId, x.Number }).IsUnique();
        model.Entity<SavedWord>().HasKey(x => new { x.UserId, x.WordId });
        model.Entity<ReadingPosition>().HasKey(x => new { x.UserId, x.BookId });
        model.Entity<DailyActivity>().HasKey(x => new { x.UserId, x.Day });
        model.Entity<ExerciseReward>().HasKey(x => new { x.UserId, x.ExerciseId, x.Day });
        model.Entity<Achievement>().HasKey(x => new { x.UserId, x.Code });
        model.HasSequence<long>("AchievementNoticeIds");
        model.Entity<Achievement>().HasIndex(x => x.NoticeId).IsUnique().HasFilter("\"NoticeId\" IS NOT NULL");
        model.Entity<AchievementState>().HasKey(x => x.UserId);
        model.Entity<AchievementState>().HasOne<UserAccount>().WithOne().HasForeignKey<AchievementState>(x => x.UserId)
            .OnDelete(DeleteBehavior.Cascade);
        model.Entity<ExerciseAttempt>().HasIndex(x => new { x.UserId, x.ExerciseId, x.CompletedAt });
        model.Entity<ContentRevision>().HasIndex(x => new { x.Kind, x.ContentId, x.Version }).IsUnique().HasFilter("\"Published\"");
        model.Entity<ContentRevision>().HasIndex(x => new { x.Kind, x.ContentId }).IsUnique().HasFilter("NOT \"Published\"");
        model.Entity<SavedWord>().HasOne(x => x.Word).WithMany().HasForeignKey(x => x.WordId);
        model.Entity<BookChapter>().HasOne(x => x.Book).WithMany(x => x.Chapters).HasForeignKey(x => x.BookId);
        model.Entity<DialogueReward>().HasKey(x => new { x.UserId, x.DialogueId, x.Day });
        model.Entity<DialogueSession>().HasIndex(x => new { x.UserId, x.DialogueId, x.CompletedAt });
        model.Entity<Grammar>().HasIndex(x => new { x.Published, x.Archived });
    }
}
