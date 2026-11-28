-- Learning skill flow (2026-11-28, docs/LEARNING_MASTERS_2026-11-28.md): practical sign-off
-- records, and when a skill level was reached / lapsed (Skill.validityMonths).
-- Additive only: a new table and nullable columns. Every statement checks first, so running it
-- twice is harmless.
-- Apply with: node scripts/apply-migration.mjs 20261128120000_learning_skill_flow [--apply]

SET XACT_ABORT ON;
BEGIN TRAN;

IF COL_LENGTH(N'dbo.EmployeeSkillLevel', N'levelAchievedAt') IS NULL ALTER TABLE [dbo].[EmployeeSkillLevel] ADD [levelAchievedAt] DATETIME2 NULL;
IF COL_LENGTH(N'dbo.EmployeeSkillLevel', N'expiredAt') IS NULL ALTER TABLE [dbo].[EmployeeSkillLevel] ADD [expiredAt] DATETIME2 NULL;

IF OBJECT_ID(N'dbo.SkillSignOff', N'U') IS NULL CREATE TABLE [dbo].[SkillSignOff] ([id] INT NOT NULL IDENTITY(1,1), [companyId] INT NOT NULL, [employeeId] INT NOT NULL, [skillId] INT NOT NULL, [proposedLevelId] INT NOT NULL, [source] NVARCHAR(20) NOT NULL, [sourceId] INT NULL, [sourceTitle] NVARCHAR(200) NULL, [scorePct] DECIMAL(5,2) NULL, [status] NVARCHAR(20) NOT NULL CONSTRAINT [SkillSignOff_status_df] DEFAULT 'PENDING', [checklistJson] NVARCHAR(max) NULL, [note] NVARCHAR(500) NULL, [decidedByUserId] INT NULL, [decidedAt] DATETIME2 NULL, [createdAt] DATETIME2 NOT NULL CONSTRAINT [SkillSignOff_createdAt_df] DEFAULT CURRENT_TIMESTAMP, [updatedAt] DATETIME2 NOT NULL, CONSTRAINT [SkillSignOff_pkey] PRIMARY KEY CLUSTERED ([id]));
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'SkillSignOff_companyId_status_idx' AND object_id = OBJECT_ID(N'dbo.SkillSignOff')) CREATE NONCLUSTERED INDEX [SkillSignOff_companyId_status_idx] ON [dbo].[SkillSignOff]([companyId], [status]);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'SkillSignOff_companyId_employeeId_skillId_idx' AND object_id = OBJECT_ID(N'dbo.SkillSignOff')) CREATE NONCLUSTERED INDEX [SkillSignOff_companyId_employeeId_skillId_idx] ON [dbo].[SkillSignOff]([companyId], [employeeId], [skillId]);

COMMIT TRAN;
