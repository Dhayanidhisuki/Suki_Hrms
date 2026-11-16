-- 20261116120000_payroll_line_payslip_facts
--
-- PayrollLine: the bank account and leave balances a payslip prints, captured
-- when the run is approved / locked (src/lib/payroll/payslip-facts.ts), so a
-- reprinted old payslip shows that month's values instead of today's. The
-- employee masters keep no history of either. The account number is stored
-- encrypted (bankAccountEnc), never in clear. Lines from runs approved before
-- this change stay NULL and keep printing the live values.
--
-- Additive and idempotent: four nullable columns, no data change.
-- APPLY BEFORE DEPLOYING the code: payroll reads PayrollLine everywhere.
-- Apply with: node scripts/apply-migration.mjs 20261116120000_payroll_line_payslip_facts --apply

IF COL_LENGTH('dbo.PayrollLine', 'bankAccountEnc') IS NULL
    ALTER TABLE [dbo].[PayrollLine] ADD [bankAccountEnc] NVARCHAR(255) NULL;

IF COL_LENGTH('dbo.PayrollLine', 'bankName') IS NULL
    ALTER TABLE [dbo].[PayrollLine] ADD [bankName] NVARCHAR(100) NULL;

IF COL_LENGTH('dbo.PayrollLine', 'leaveBalanceJson') IS NULL
    ALTER TABLE [dbo].[PayrollLine] ADD [leaveBalanceJson] NVARCHAR(500) NULL;

IF COL_LENGTH('dbo.PayrollLine', 'factsCapturedAt') IS NULL
    ALTER TABLE [dbo].[PayrollLine] ADD [factsCapturedAt] DATETIME2 NULL;
