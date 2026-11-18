-- Masters > Salary Components: optional default (suggested) amount per component.
-- New Revision pre-fills it; HR can still change it per employee. Additive only.
-- Apply with: node scripts/apply-migration.mjs 20261118110000_salary_component_default_amount [--apply]

SET XACT_ABORT ON;
BEGIN TRAN;

IF COL_LENGTH(N'dbo.SalaryComponent', N'defaultAmount') IS NULL
  ALTER TABLE [dbo].[SalaryComponent] ADD [defaultAmount] DECIMAL(12,2) NULL;

COMMIT TRAN;
