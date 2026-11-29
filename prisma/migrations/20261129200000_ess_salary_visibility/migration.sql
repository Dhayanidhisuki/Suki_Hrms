-- ESS salary visibility (2026-11-29): Masters > Payroll Display Config gets
-- "Show salary details in Employee Self Service". On by default, so every
-- company keeps today's behaviour until an admin turns it off.
-- Additive only: one new column with a default. Checks first, so running it
-- twice is harmless.
-- Apply with: node scripts/apply-migration.mjs 20261129200000_ess_salary_visibility [--apply]

SET XACT_ABORT ON;
BEGIN TRAN;

IF COL_LENGTH(N'dbo.PayrollDisplayConfig', N'showSalaryInEss') IS NULL
  ALTER TABLE [dbo].[PayrollDisplayConfig] ADD [showSalaryInEss] BIT NOT NULL CONSTRAINT [PayrollDisplayConfig_showSalaryInEss_df] DEFAULT 1;

COMMIT TRAN;
