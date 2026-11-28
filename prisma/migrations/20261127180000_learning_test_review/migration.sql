-- Learning online courses, phase 4 (docs/LEARNING_ONLINE_COURSES_PHASES_2026-11-27.md):
-- HR / reporting manager review of every test result, retests (rounds), the
-- completion celebration flag.
-- Additive only: a new table and nullable / defaulted columns. Every statement checks first,
-- so running it twice is harmless.
-- Apply with: node scripts/apply-migration.mjs 20261127180000_learning_test_review [--apply]

SET XACT_ABORT ON;
BEGIN TRAN;

IF COL_LENGTH(N'dbo.CourseTestAttempt', N'round') IS NULL ALTER TABLE [dbo].[CourseTestAttempt] ADD [round] INT NOT NULL CONSTRAINT [CourseTestAttempt_round_df] DEFAULT 0;
IF COL_LENGTH(N'dbo.CourseTestAttempt', N'reviewStatus') IS NULL ALTER TABLE [dbo].[CourseTestAttempt] ADD [reviewStatus] NVARCHAR(20) NOT NULL CONSTRAINT [CourseTestAttempt_reviewStatus_df] DEFAULT 'PENDING';
IF COL_LENGTH(N'dbo.CourseTestAttempt', N'reviewedByUserId') IS NULL ALTER TABLE [dbo].[CourseTestAttempt] ADD [reviewedByUserId] INT NULL;
IF COL_LENGTH(N'dbo.CourseTestAttempt', N'reviewedAt') IS NULL ALTER TABLE [dbo].[CourseTestAttempt] ADD [reviewedAt] DATETIME2 NULL;
IF COL_LENGTH(N'dbo.CourseTestAttempt', N'reviewNote') IS NULL ALTER TABLE [dbo].[CourseTestAttempt] ADD [reviewNote] NVARCHAR(500) NULL;
IF COL_LENGTH(N'dbo.CourseModuleProgress', N'retestRound') IS NULL ALTER TABLE [dbo].[CourseModuleProgress] ADD [retestRound] INT NOT NULL CONSTRAINT [CourseModuleProgress_retestRound_df] DEFAULT 0;
IF COL_LENGTH(N'dbo.CourseEnrollment', N'celebratedAt') IS NULL ALTER TABLE [dbo].[CourseEnrollment] ADD [celebratedAt] DATETIME2 NULL;

IF OBJECT_ID(N'dbo.CourseRetest', N'U') IS NULL CREATE TABLE [dbo].[CourseRetest] ([id] INT NOT NULL IDENTITY(1,1), [companyId] INT NOT NULL, [enrollmentId] INT NOT NULL, [moduleId] INT NOT NULL, [round] INT NOT NULL, [attemptId] INT NULL, [reason] NVARCHAR(500) NOT NULL, [lessonIdsJson] NVARCHAR(max) NULL, [orderedByUserId] INT NULL, [createdAt] DATETIME2 NOT NULL CONSTRAINT [CourseRetest_createdAt_df] DEFAULT CURRENT_TIMESTAMP, CONSTRAINT [CourseRetest_pkey] PRIMARY KEY CLUSTERED ([id]));
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'CourseRetest_companyId_enrollmentId_idx' AND object_id = OBJECT_ID(N'dbo.CourseRetest')) CREATE NONCLUSTERED INDEX [CourseRetest_companyId_enrollmentId_idx] ON [dbo].[CourseRetest]([companyId], [enrollmentId]);

COMMIT TRAN;
