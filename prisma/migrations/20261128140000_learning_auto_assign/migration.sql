-- Learning auto-assign (2026-11-28): a skill gap gets its matching Training Catalogue training
-- automatically, when the company switches it on. Settings live on OnlineCourseSetting.
-- Additive only: defaulted columns (off by default). Every statement checks first.
-- Apply with: node scripts/apply-migration.mjs 20261128140000_learning_auto_assign [--apply]

SET XACT_ABORT ON;
BEGIN TRAN;

IF COL_LENGTH(N'dbo.OnlineCourseSetting', N'autoAssignEnabled') IS NULL ALTER TABLE [dbo].[OnlineCourseSetting] ADD [autoAssignEnabled] BIT NOT NULL CONSTRAINT [OnlineCourseSetting_autoAssignEnabled_df] DEFAULT 0;
IF COL_LENGTH(N'dbo.OnlineCourseSetting', N'autoAssignDueDays') IS NULL ALTER TABLE [dbo].[OnlineCourseSetting] ADD [autoAssignDueDays] INT NOT NULL CONSTRAINT [OnlineCourseSetting_autoAssignDueDays_df] DEFAULT 30;
IF COL_LENGTH(N'dbo.OnlineCourseSetting', N'autoAssignMode') IS NULL ALTER TABLE [dbo].[OnlineCourseSetting] ADD [autoAssignMode] NVARCHAR(10) NOT NULL CONSTRAINT [OnlineCourseSetting_autoAssignMode_df] DEFAULT 'ONLINE';

COMMIT TRAN;
