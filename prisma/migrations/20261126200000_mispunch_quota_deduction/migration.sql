-- Mis-punch policy: one shared monthly limit for missing-punch and
-- wrong-time requests, and a configurable salary deduction for missing-punch
-- days still open at finalise. Defaults keep the old rule (each open MP day
-- = 1 full day unpaid). Only adds columns; safe to run again.

IF COL_LENGTH('dbo.MispunchPolicy', 'countMissingPunch') IS NULL
  ALTER TABLE [dbo].[MispunchPolicy] ADD [countMissingPunch] BIT NOT NULL CONSTRAINT [MispunchPolicy_countMissingPunch_df] DEFAULT 1;
IF COL_LENGTH('dbo.MispunchPolicy', 'countWrongTime') IS NULL
  ALTER TABLE [dbo].[MispunchPolicy] ADD [countWrongTime] BIT NOT NULL CONSTRAINT [MispunchPolicy_countWrongTime_df] DEFAULT 1;
IF COL_LENGTH('dbo.MispunchPolicy', 'countRejected') IS NULL
  ALTER TABLE [dbo].[MispunchPolicy] ADD [countRejected] BIT NOT NULL CONSTRAINT [MispunchPolicy_countRejected_df] DEFAULT 0;
IF COL_LENGTH('dbo.MispunchPolicy', 'mpDeductMode') IS NULL
  ALTER TABLE [dbo].[MispunchPolicy] ADD [mpDeductMode] NVARCHAR(10) NOT NULL CONSTRAINT [MispunchPolicy_mpDeductMode_df] DEFAULT 'DAY';
IF COL_LENGTH('dbo.MispunchPolicy', 'mpDeductDays') IS NULL
  ALTER TABLE [dbo].[MispunchPolicy] ADD [mpDeductDays] DECIMAL(4,2) NOT NULL CONSTRAINT [MispunchPolicy_mpDeductDays_df] DEFAULT 1;
IF COL_LENGTH('dbo.MispunchPolicy', 'mpGroupSize') IS NULL
  ALTER TABLE [dbo].[MispunchPolicy] ADD [mpGroupSize] INT NOT NULL CONSTRAINT [MispunchPolicy_mpGroupSize_df] DEFAULT 3;
IF COL_LENGTH('dbo.MispunchPolicy', 'mpFreeDays') IS NULL
  ALTER TABLE [dbo].[MispunchPolicy] ADD [mpFreeDays] INT NOT NULL CONSTRAINT [MispunchPolicy_mpFreeDays_df] DEFAULT 0;
IF COL_LENGTH('dbo.MispunchPolicy', 'mpOffDayPaid') IS NULL
  ALTER TABLE [dbo].[MispunchPolicy] ADD [mpOffDayPaid] BIT NOT NULL CONSTRAINT [MispunchPolicy_mpOffDayPaid_df] DEFAULT 0;

IF COL_LENGTH('dbo.MispunchCorrection', 'correctionType') IS NULL
  ALTER TABLE [dbo].[MispunchCorrection] ADD [correctionType] NVARCHAR(20) NULL;

IF COL_LENGTH('dbo.MonthlyAttendanceSummary', 'mispunchDeductionDays') IS NULL
  ALTER TABLE [dbo].[MonthlyAttendanceSummary] ADD [mispunchDeductionDays] DECIMAL(5,2) NOT NULL CONSTRAINT [MonthlyAttendanceSummary_mispunchDeductionDays_df] DEFAULT 0;
