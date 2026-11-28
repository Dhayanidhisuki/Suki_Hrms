-- Learning online courses, phase 3 (docs/LEARNING_ONLINE_COURSES_PHASES_2026-11-27.md):
-- protected test screen — screen exits per attempt, saved answers, HR flag.
-- Additive only: nullable / defaulted columns. Every statement checks first, so running it twice is harmless.
-- Apply with: node scripts/apply-migration.mjs 20261127160000_learning_protected_test [--apply]

SET XACT_ABORT ON;
BEGIN TRAN;

IF COL_LENGTH(N'dbo.CourseTestAttempt', N'screenExits') IS NULL ALTER TABLE [dbo].[CourseTestAttempt] ADD [screenExits] INT NOT NULL CONSTRAINT [CourseTestAttempt_screenExits_df] DEFAULT 0;
IF COL_LENGTH(N'dbo.CourseTestAttempt', N'screenExitsJson') IS NULL ALTER TABLE [dbo].[CourseTestAttempt] ADD [screenExitsJson] NVARCHAR(max) NULL;
IF COL_LENGTH(N'dbo.CourseTestAttempt', N'draftAnswersJson') IS NULL ALTER TABLE [dbo].[CourseTestAttempt] ADD [draftAnswersJson] NVARCHAR(max) NULL;
IF COL_LENGTH(N'dbo.CourseTestAttempt', N'flaggedForReview') IS NULL ALTER TABLE [dbo].[CourseTestAttempt] ADD [flaggedForReview] BIT NOT NULL CONSTRAINT [CourseTestAttempt_flaggedForReview_df] DEFAULT 0;
IF COL_LENGTH(N'dbo.CourseTestAttempt', N'flagReason') IS NULL ALTER TABLE [dbo].[CourseTestAttempt] ADD [flagReason] NVARCHAR(200) NULL;

COMMIT TRAN;
