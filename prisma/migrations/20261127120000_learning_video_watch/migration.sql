-- Learning online courses, phase 1 (docs/LEARNING_ONLINE_COURSES_PHASES_2026-11-27.md):
-- video watch % (played ranges only), resume position, required watch % per video lesson.
-- Additive only: nullable / defaulted columns. Every statement checks first, so running it twice is harmless.
-- Apply with: node scripts/apply-migration.mjs 20261127120000_learning_video_watch [--apply]

SET XACT_ABORT ON;
BEGIN TRAN;

IF COL_LENGTH(N'dbo.CourseModule', N'requiredWatchPct') IS NULL ALTER TABLE [dbo].[CourseModule] ADD [requiredWatchPct] INT NULL;

IF COL_LENGTH(N'dbo.CourseModuleProgress', N'watchedSegmentsJson') IS NULL ALTER TABLE [dbo].[CourseModuleProgress] ADD [watchedSegmentsJson] NVARCHAR(max) NULL;
IF COL_LENGTH(N'dbo.CourseModuleProgress', N'watchPct') IS NULL ALTER TABLE [dbo].[CourseModuleProgress] ADD [watchPct] DECIMAL(5,2) NOT NULL CONSTRAINT [CourseModuleProgress_watchPct_df] DEFAULT 0;
IF COL_LENGTH(N'dbo.CourseModuleProgress', N'lastPositionSeconds') IS NULL ALTER TABLE [dbo].[CourseModuleProgress] ADD [lastPositionSeconds] INT NOT NULL CONSTRAINT [CourseModuleProgress_lastPositionSeconds_df] DEFAULT 0;
IF COL_LENGTH(N'dbo.CourseModuleProgress', N'videoDurationSeconds') IS NULL ALTER TABLE [dbo].[CourseModuleProgress] ADD [videoDurationSeconds] INT NULL;
IF COL_LENGTH(N'dbo.CourseModuleProgress', N'lastWatchAt') IS NULL ALTER TABLE [dbo].[CourseModuleProgress] ADD [lastWatchAt] DATETIME2 NULL;

COMMIT TRAN;
