-- Learning Phase 7 — performance link (2026-11-28, docs/LEARNING_ONLINE_COURSES_PHASES_2026-11-27.md):
-- an appraisal KPI / competency mapped to a skill level (Masters → Learning → Performance Link).
-- Additive only: one new table. Every statement checks first, so running it twice is harmless.
-- Apply with: node scripts/apply-migration.mjs 20261128160000_learning_performance_link [--apply]

SET XACT_ABORT ON;
BEGIN TRAN;

IF OBJECT_ID(N'dbo.LearningPerformanceLink', N'U') IS NULL CREATE TABLE [dbo].[LearningPerformanceLink] ([id] INT NOT NULL IDENTITY(1,1), [companyId] INT NOT NULL, [sourceType] NVARCHAR(20) NOT NULL, [sourceCode] NVARCHAR(30) NOT NULL, [skillId] INT NOT NULL, [levelId] INT NOT NULL, [createdAt] DATETIME2 NOT NULL CONSTRAINT [LearningPerformanceLink_createdAt_df] DEFAULT CURRENT_TIMESTAMP, [updatedAt] DATETIME2 NOT NULL, CONSTRAINT [LearningPerformanceLink_pkey] PRIMARY KEY CLUSTERED ([id]));
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'LearningPerformanceLink_companyId_sourceType_sourceCode_idx' AND object_id = OBJECT_ID(N'dbo.LearningPerformanceLink')) CREATE NONCLUSTERED INDEX [LearningPerformanceLink_companyId_sourceType_sourceCode_idx] ON [dbo].[LearningPerformanceLink]([companyId], [sourceType], [sourceCode]);

COMMIT TRAN;
