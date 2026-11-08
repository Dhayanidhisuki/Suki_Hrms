-- 20261025100000_loan_type_max_net_percent
--
-- Salary advance cap: a loan type may limit what an employee can apply for to
-- a percentage of their current monthly net salary (ESS > Loans).
-- Additive and idempotent. NOT APPLIED — run only when approved:
--
-- Apply with: node scripts/apply-migration.mjs 20261025100000_loan_type_max_net_percent --apply

IF COL_LENGTH('dbo.LoanType', 'maxPercentOfNetSalary') IS NULL
    ALTER TABLE [dbo].[LoanType] ADD [maxPercentOfNetSalary] DECIMAL(5, 2) NULL;
