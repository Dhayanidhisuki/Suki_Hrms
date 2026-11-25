-- The payroll month in which a salary revision's arrear is to be paid (NULL = not decided).
-- Set when the revision is approved, or later on Payroll > Arrears.
-- Additive. Safe to run again.
IF COL_LENGTH('dbo.SalaryRevisionRequest', 'plannedArrearYear') IS NULL
  ALTER TABLE [dbo].[SalaryRevisionRequest] ADD [plannedArrearYear] INT NULL;

IF COL_LENGTH('dbo.SalaryRevisionRequest', 'plannedArrearMonth') IS NULL
  ALTER TABLE [dbo].[SalaryRevisionRequest] ADD [plannedArrearMonth] INT NULL;
