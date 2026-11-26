-- LOM by late / early counts (Masters > LOM Configuration). Off (MINUTES) until
-- a company turns it on. Additive. Safe to run again.
IF COL_LENGTH('dbo.LomConfig', 'deductionMode') IS NULL
  ALTER TABLE [dbo].[LomConfig] ADD [deductionMode] NVARCHAR(20) NOT NULL CONSTRAINT [LomConfig_deductionMode_df] DEFAULT 'MINUTES';

IF COL_LENGTH('dbo.LomConfig', 'countMethod') IS NULL
  ALTER TABLE [dbo].[LomConfig] ADD [countMethod] NVARCHAR(20) NOT NULL CONSTRAINT [LomConfig_countMethod_df] DEFAULT 'ADD';

IF COL_LENGTH('dbo.LomConfig', 'countsPerStep') IS NULL
  ALTER TABLE [dbo].[LomConfig] ADD [countsPerStep] INT NOT NULL CONSTRAINT [LomConfig_countsPerStep_df] DEFAULT 3;

IF COL_LENGTH('dbo.LomConfig', 'earlyCountsPerStep') IS NULL
  ALTER TABLE [dbo].[LomConfig] ADD [earlyCountsPerStep] INT NULL;

IF COL_LENGTH('dbo.LomConfig', 'daysPerStep') IS NULL
  ALTER TABLE [dbo].[LomConfig] ADD [daysPerStep] DECIMAL(4,2) NOT NULL CONSTRAINT [LomConfig_daysPerStep_df] DEFAULT 0.5;

IF COL_LENGTH('dbo.LomConfig', 'repeatSteps') IS NULL
  ALTER TABLE [dbo].[LomConfig] ADD [repeatSteps] BIT NOT NULL CONSTRAINT [LomConfig_repeatSteps_df] DEFAULT 1;

IF COL_LENGTH('dbo.LomConfig', 'maxDaysPerMonth') IS NULL
  ALTER TABLE [dbo].[LomConfig] ADD [maxDaysPerMonth] DECIMAL(5,2) NULL;
