-- Leave Policy page (2026-11-27): one page for every leave rule.
-- LeaveMaster.policyEffectiveFrom is the switch — NULL keeps a leave type
-- exactly as it behaves today; nothing new is checked until HR saves the type
-- on the Leave Policy page with a date. Other new columns are NULL / 0.
-- Safe to run again.

IF COL_LENGTH('dbo.LeaveMaster', 'policyEffectiveFrom') IS NULL
  ALTER TABLE [dbo].[LeaveMaster] ADD [policyEffectiveFrom] DATE NULL;
IF COL_LENGTH('dbo.LeaveMaster', 'minServiceDays') IS NULL
  ALTER TABLE [dbo].[LeaveMaster] ADD [minServiceDays] INT NULL;
IF COL_LENGTH('dbo.LeaveMaster', 'applicableCategoryIds') IS NULL
  ALTER TABLE [dbo].[LeaveMaster] ADD [applicableCategoryIds] NVARCHAR(300) NULL;
IF COL_LENGTH('dbo.LeaveMaster', 'applicableUnitIds') IS NULL
  ALTER TABLE [dbo].[LeaveMaster] ADD [applicableUnitIds] NVARCHAR(300) NULL;
IF COL_LENGTH('dbo.LeaveMaster', 'maxDaysPerMonth') IS NULL
  ALTER TABLE [dbo].[LeaveMaster] ADD [maxDaysPerMonth] DECIMAL(6,2) NULL;
IF COL_LENGTH('dbo.LeaveMaster', 'noticeAction') IS NULL
  ALTER TABLE [dbo].[LeaveMaster] ADD [noticeAction] NVARCHAR(8) NULL;
IF COL_LENGTH('dbo.LeaveMaster', 'sandwichPaid') IS NULL
  ALTER TABLE [dbo].[LeaveMaster] ADD [sandwichPaid] BIT NOT NULL CONSTRAINT [LeaveMaster_sandwichPaid_df] DEFAULT 0;
IF COL_LENGTH('dbo.LeaveMaster', 'negativeMode') IS NULL
  ALTER TABLE [dbo].[LeaveMaster] ADD [negativeMode] NVARCHAR(8) NULL;
IF COL_LENGTH('dbo.LeaveMaster', 'negativeLimitDays') IS NULL
  ALTER TABLE [dbo].[LeaveMaster] ADD [negativeLimitDays] DECIMAL(6,2) NULL;
IF COL_LENGTH('dbo.LeaveMaster', 'maxBalanceDays') IS NULL
  ALTER TABLE [dbo].[LeaveMaster] ADD [maxBalanceDays] DECIMAL(6,2) NULL;
IF COL_LENGTH('dbo.LeaveMaster', 'yearEndPay') IS NULL
  ALTER TABLE [dbo].[LeaveMaster] ADD [yearEndPay] BIT NOT NULL CONSTRAINT [LeaveMaster_yearEndPay_df] DEFAULT 0;
IF COL_LENGTH('dbo.LeaveMaster', 'yearEndPayMaxDays') IS NULL
  ALTER TABLE [dbo].[LeaveMaster] ADD [yearEndPayMaxDays] DECIMAL(6,2) NULL;
IF COL_LENGTH('dbo.LeaveMaster', 'payAtExit') IS NULL
  ALTER TABLE [dbo].[LeaveMaster] ADD [payAtExit] BIT NOT NULL CONSTRAINT [LeaveMaster_payAtExit_df] DEFAULT 0;

IF COL_LENGTH('dbo.CompOffPolicy', 'hourSlabs') IS NULL
  ALTER TABLE [dbo].[CompOffPolicy] ADD [hourSlabs] NVARCHAR(400) NULL;

IF COL_LENGTH('dbo.LeaveApplication', 'policyFlags') IS NULL
  ALTER TABLE [dbo].[LeaveApplication] ADD [policyFlags] NVARCHAR(500) NULL;
