-- ESS salary visibility default OFF (2026-11-29, user: "default turn it off …
-- when they on it should on, until then it should off").
-- 20261129200000_ess_salary_visibility added PayrollDisplayConfig.showSalaryInEss
-- with default 1. Salary details are now hidden from Employee Self Service until
-- an admin ticks Masters > Payroll Display Config > "Show Salary Details in
-- Employee Self Service". The column default becomes 0, and — only at that
-- one switch from the old default — existing rows (which only had the old
-- default; the setting was not deployed yet) are set to 0. Running it again
-- changes nothing, so a company that later turns it on keeps it on.
-- Apply with: node scripts/apply-migration.mjs 20261129210000_ess_salary_default_off [--apply]

SET XACT_ABORT ON;
BEGIN TRAN;

IF EXISTS (SELECT 1 FROM sys.default_constraints WHERE name = N'PayrollDisplayConfig_showSalaryInEss_df' AND parent_object_id = OBJECT_ID(N'dbo.PayrollDisplayConfig') AND definition <> N'((0))')
BEGIN
  ALTER TABLE [dbo].[PayrollDisplayConfig] DROP CONSTRAINT [PayrollDisplayConfig_showSalaryInEss_df]
  ALTER TABLE [dbo].[PayrollDisplayConfig] ADD CONSTRAINT [PayrollDisplayConfig_showSalaryInEss_df] DEFAULT 0 FOR [showSalaryInEss]
  EXEC (N'UPDATE [dbo].[PayrollDisplayConfig] SET [showSalaryInEss] = 0 WHERE [showSalaryInEss] = 1')
END;

COMMIT TRAN;
