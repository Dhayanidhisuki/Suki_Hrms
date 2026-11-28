-- Learning masters rework (2026-11-28, docs/LEARNING_MASTERS_2026-11-28.md):
-- skill practical sign-off + validity, training level steps (online course and classroom
-- program), score bands, learning roles.
-- Additive only: new tables and nullable / defaulted columns. Every statement checks first,
-- so running it twice is harmless.
-- Apply with: node scripts/apply-migration.mjs 20261128100000_learning_masters [--apply]

SET XACT_ABORT ON;
BEGIN TRAN;

IF COL_LENGTH(N'dbo.Skill', N'practicalSignOff') IS NULL ALTER TABLE [dbo].[Skill] ADD [practicalSignOff] BIT NOT NULL CONSTRAINT [Skill_practicalSignOff_df] DEFAULT 0;
IF COL_LENGTH(N'dbo.Skill', N'practicalChecklistId') IS NULL ALTER TABLE [dbo].[Skill] ADD [practicalChecklistId] INT NULL;
IF COL_LENGTH(N'dbo.Skill', N'validityMonths') IS NULL ALTER TABLE [dbo].[Skill] ADD [validityMonths] INT NULL;
IF COL_LENGTH(N'dbo.Skill', N'expiryAction') IS NULL ALTER TABLE [dbo].[Skill] ADD [expiryAction] NVARCHAR(20) NULL;
IF COL_LENGTH(N'dbo.Course', N'skillFromLevelId') IS NULL ALTER TABLE [dbo].[Course] ADD [skillFromLevelId] INT NULL;
IF COL_LENGTH(N'dbo.TrainingProgram', N'fromLevelId') IS NULL ALTER TABLE [dbo].[TrainingProgram] ADD [fromLevelId] INT NULL;
IF COL_LENGTH(N'dbo.TrainingProgram', N'toLevelId') IS NULL ALTER TABLE [dbo].[TrainingProgram] ADD [toLevelId] INT NULL;

IF OBJECT_ID(N'dbo.LearningScoreBand', N'U') IS NULL CREATE TABLE [dbo].[LearningScoreBand] ([id] INT NOT NULL IDENTITY(1,1), [companyId] INT NOT NULL, [skillId] INT NULL, [minScore] DECIMAL(5,2) NOT NULL, [levelId] INT NOT NULL, [createdAt] DATETIME2 NOT NULL CONSTRAINT [LearningScoreBand_createdAt_df] DEFAULT CURRENT_TIMESTAMP, [updatedAt] DATETIME2 NOT NULL, CONSTRAINT [LearningScoreBand_pkey] PRIMARY KEY CLUSTERED ([id]));
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'LearningScoreBand_companyId_skillId_idx' AND object_id = OBJECT_ID(N'dbo.LearningScoreBand')) CREATE NONCLUSTERED INDEX [LearningScoreBand_companyId_skillId_idx] ON [dbo].[LearningScoreBand]([companyId], [skillId]);

IF OBJECT_ID(N'dbo.LearningRoleRule', N'U') IS NULL CREATE TABLE [dbo].[LearningRoleRule] ([id] INT NOT NULL IDENTITY(1,1), [companyId] INT NOT NULL, [action] NVARCHAR(20) NOT NULL, [who] NVARCHAR(30) NOT NULL, [roleId] INT NULL, [createdAt] DATETIME2 NOT NULL CONSTRAINT [LearningRoleRule_createdAt_df] DEFAULT CURRENT_TIMESTAMP, CONSTRAINT [LearningRoleRule_pkey] PRIMARY KEY CLUSTERED ([id]));
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'LearningRoleRule_companyId_action_idx' AND object_id = OBJECT_ID(N'dbo.LearningRoleRule')) CREATE NONCLUSTERED INDEX [LearningRoleRule_companyId_action_idx] ON [dbo].[LearningRoleRule]([companyId], [action]);

COMMIT TRAN;
