-- Learning online courses, phase 5 (docs/LEARNING_ONLINE_COURSES_PHASES_2026-11-27.md):
-- repeating courses with a different video (FR-42), cycle history, and the per-day
-- learning time behind the learning home's weekly hours.
-- Additive only: new tables and nullable / defaulted columns. Every statement checks first,
-- so running it twice is harmless.
-- Apply with: node scripts/apply-migration.mjs 20261127200000_learning_home_repeat [--apply]

SET XACT_ABORT ON;
BEGIN TRAN;

IF COL_LENGTH(N'dbo.Course', N'repeatEveryMonths') IS NULL ALTER TABLE [dbo].[Course] ADD [repeatEveryMonths] INT NULL;
IF COL_LENGTH(N'dbo.CourseModule', N'repeatUrl') IS NULL ALTER TABLE [dbo].[CourseModule] ADD [repeatUrl] NVARCHAR(1000) NULL;
IF COL_LENGTH(N'dbo.CourseEnrollment', N'cycle') IS NULL ALTER TABLE [dbo].[CourseEnrollment] ADD [cycle] INT NOT NULL CONSTRAINT [CourseEnrollment_cycle_df] DEFAULT 1;
IF COL_LENGTH(N'dbo.CourseModuleProgress', N'videoUrl') IS NULL ALTER TABLE [dbo].[CourseModuleProgress] ADD [videoUrl] NVARCHAR(1000) NULL;

IF OBJECT_ID(N'dbo.CourseCycleHistory', N'U') IS NULL CREATE TABLE [dbo].[CourseCycleHistory] ([id] INT NOT NULL IDENTITY(1,1), [companyId] INT NOT NULL, [enrollmentId] INT NOT NULL, [employeeId] INT NOT NULL, [courseId] INT NOT NULL, [cycle] INT NOT NULL, [completedAt] DATETIME2 NOT NULL, [scorePct] DECIMAL(5,2) NULL, [videosJson] NVARCHAR(max) NULL, [createdAt] DATETIME2 NOT NULL CONSTRAINT [CourseCycleHistory_createdAt_df] DEFAULT CURRENT_TIMESTAMP, CONSTRAINT [CourseCycleHistory_pkey] PRIMARY KEY CLUSTERED ([id]), CONSTRAINT [CourseCycleHistory_enrollmentId_cycle_key] UNIQUE NONCLUSTERED ([enrollmentId], [cycle]));
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'CourseCycleHistory_companyId_employeeId_idx' AND object_id = OBJECT_ID(N'dbo.CourseCycleHistory')) CREATE NONCLUSTERED INDEX [CourseCycleHistory_companyId_employeeId_idx] ON [dbo].[CourseCycleHistory]([companyId], [employeeId]);

IF OBJECT_ID(N'dbo.CourseLearningDay', N'U') IS NULL CREATE TABLE [dbo].[CourseLearningDay] ([id] INT NOT NULL IDENTITY(1,1), [companyId] INT NOT NULL, [employeeId] INT NOT NULL, [day] DATE NOT NULL, [seconds] INT NOT NULL CONSTRAINT [CourseLearningDay_seconds_df] DEFAULT 0, [updatedAt] DATETIME2 NOT NULL, CONSTRAINT [CourseLearningDay_pkey] PRIMARY KEY CLUSTERED ([id]), CONSTRAINT [CourseLearningDay_companyId_employeeId_day_key] UNIQUE NONCLUSTERED ([companyId], [employeeId], [day]));

COMMIT TRAN;
