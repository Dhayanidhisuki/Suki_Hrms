-- Learning online courses, phase 2 (docs/LEARNING_ONLINE_COURSES_PHASES_2026-11-27.md):
-- negative marks on Question Bank questions, a lesson's test group + setting overrides,
-- company test defaults (OnlineCourseSetting) and test attempts (CourseTestAttempt).
-- Additive only: new tables and nullable / defaulted columns. Every statement checks first,
-- so running it twice is harmless.
-- Apply with: node scripts/apply-migration.mjs 20261127140000_learning_course_tests [--apply]

SET XACT_ABORT ON;
BEGIN TRAN;

IF COL_LENGTH(N'dbo.QuestionBank', N'negativeMarks') IS NULL ALTER TABLE [dbo].[QuestionBank] ADD [negativeMarks] DECIMAL(6,2) NOT NULL CONSTRAINT [QuestionBank_negativeMarks_df] DEFAULT 0;
IF COL_LENGTH(N'dbo.CourseModule', N'testGroupId') IS NULL ALTER TABLE [dbo].[CourseModule] ADD [testGroupId] INT NULL;
IF COL_LENGTH(N'dbo.CourseModule', N'testSettingsJson') IS NULL ALTER TABLE [dbo].[CourseModule] ADD [testSettingsJson] NVARCHAR(max) NULL;

IF OBJECT_ID(N'dbo.OnlineCourseSetting', N'U') IS NULL CREATE TABLE [dbo].[OnlineCourseSetting] ([id] INT NOT NULL IDENTITY(1,1), [companyId] INT NOT NULL, [requiredWatchPct] INT NOT NULL CONSTRAINT [OnlineCourseSetting_requiredWatchPct_df] DEFAULT 90, [questionsMode] NVARCHAR(10) NOT NULL CONSTRAINT [OnlineCourseSetting_questionsMode_df] DEFAULT 'ALL', [randomCount] INT NULL, [shuffle] BIT NOT NULL CONSTRAINT [OnlineCourseSetting_shuffle_df] DEFAULT 1, [passMarkPct] INT NOT NULL CONSTRAINT [OnlineCourseSetting_passMarkPct_df] DEFAULT 70, [attemptsAllowed] INT NOT NULL CONSTRAINT [OnlineCourseSetting_attemptsAllowed_df] DEFAULT 3, [timeLimitMinutes] INT NULL, [screenExitLimit] INT NOT NULL CONSTRAINT [OnlineCourseSetting_screenExitLimit_df] DEFAULT 3, [showAnswers] NVARCHAR(20) NOT NULL CONSTRAINT [OnlineCourseSetting_showAnswers_df] DEFAULT 'AFTER_PASS', [createdAt] DATETIME2 NOT NULL CONSTRAINT [OnlineCourseSetting_createdAt_df] DEFAULT CURRENT_TIMESTAMP, [updatedAt] DATETIME2 NOT NULL, CONSTRAINT [OnlineCourseSetting_pkey] PRIMARY KEY CLUSTERED ([id]), CONSTRAINT [OnlineCourseSetting_companyId_key] UNIQUE NONCLUSTERED ([companyId]));

IF OBJECT_ID(N'dbo.CourseTestAttempt', N'U') IS NULL CREATE TABLE [dbo].[CourseTestAttempt] ([id] INT NOT NULL IDENTITY(1,1), [companyId] INT NOT NULL, [enrollmentId] INT NOT NULL, [moduleId] INT NOT NULL, [employeeId] INT NOT NULL, [attemptNumber] INT NOT NULL, [questionsJson] NVARCHAR(max) NOT NULL, [answersJson] NVARCHAR(max) NULL, [marksObtained] DECIMAL(8,2) NOT NULL CONSTRAINT [CourseTestAttempt_marksObtained_df] DEFAULT 0, [totalMarks] DECIMAL(8,2) NOT NULL CONSTRAINT [CourseTestAttempt_totalMarks_df] DEFAULT 0, [scorePct] DECIMAL(5,2) NOT NULL CONSTRAINT [CourseTestAttempt_scorePct_df] DEFAULT 0, [passMarkPct] INT NOT NULL, [result] NVARCHAR(20) NOT NULL CONSTRAINT [CourseTestAttempt_result_df] DEFAULT 'IN_PROGRESS', [settingsJson] NVARCHAR(max) NOT NULL, [watchPctAtStart] DECIMAL(5,2) NOT NULL CONSTRAINT [CourseTestAttempt_watchPctAtStart_df] DEFAULT 0, [startedAt] DATETIME2 NOT NULL CONSTRAINT [CourseTestAttempt_startedAt_df] DEFAULT CURRENT_TIMESTAMP, [deadlineAt] DATETIME2 NULL, [submittedAt] DATETIME2 NULL, [autoSubmitted] BIT NOT NULL CONSTRAINT [CourseTestAttempt_autoSubmitted_df] DEFAULT 0, [createdAt] DATETIME2 NOT NULL CONSTRAINT [CourseTestAttempt_createdAt_df] DEFAULT CURRENT_TIMESTAMP, [updatedAt] DATETIME2 NOT NULL, CONSTRAINT [CourseTestAttempt_pkey] PRIMARY KEY CLUSTERED ([id]), CONSTRAINT [CourseTestAttempt_enrollmentId_moduleId_attemptNumber_key] UNIQUE NONCLUSTERED ([enrollmentId], [moduleId], [attemptNumber]));
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'CourseTestAttempt_companyId_employeeId_idx' AND object_id = OBJECT_ID(N'dbo.CourseTestAttempt')) CREATE NONCLUSTERED INDEX [CourseTestAttempt_companyId_employeeId_idx] ON [dbo].[CourseTestAttempt]([companyId], [employeeId]);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'CourseTestAttempt_companyId_moduleId_idx' AND object_id = OBJECT_ID(N'dbo.CourseTestAttempt')) CREATE NONCLUSTERED INDEX [CourseTestAttempt_companyId_moduleId_idx] ON [dbo].[CourseTestAttempt]([companyId], [moduleId]);

COMMIT TRAN;
