-- Insurance Applicable (2026-12-04), modelled on PF Applicable.
-- 1. JobInfo.insuranceApplicable: employee is eligible for medical insurance.
-- 2. SalaryComponent.isInsurance: marks the insurance deduction component.
-- Both default off, so payroll is unchanged until a component is marked.
-- Safe to run again.

IF COL_LENGTH('dbo.JobInfo', 'insuranceApplicable') IS NULL
  ALTER TABLE [dbo].[JobInfo] ADD [insuranceApplicable] BIT NOT NULL CONSTRAINT [JobInfo_insuranceApplicable_df] DEFAULT 0;

IF COL_LENGTH('dbo.SalaryComponent', 'isInsurance') IS NULL
  ALTER TABLE [dbo].[SalaryComponent] ADD [isInsurance] BIT NOT NULL CONSTRAINT [SalaryComponent_isInsurance_df] DEFAULT 0;

-- 3. JobInfo.insuranceAmount: the employee's slab (e.g. 1000 / 600 a month).
-- 4. SalaryComponent.insuranceSlabs: the slabs HR picks from, e.g. '1000,600'.
IF COL_LENGTH('dbo.JobInfo', 'insuranceAmount') IS NULL
  ALTER TABLE [dbo].[JobInfo] ADD [insuranceAmount] DECIMAL(18,2) NULL;

IF COL_LENGTH('dbo.SalaryComponent', 'insuranceSlabs') IS NULL
  ALTER TABLE [dbo].[SalaryComponent] ADD [insuranceSlabs] NVARCHAR(100) NULL;
