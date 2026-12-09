-- 20261209150000_on_duty_location_policy
--
-- Live On-Duty location proof: a per-company On-Duty policy (what to check, whether
-- Start OD needs the phone's location, whether Start OD can stand in for the check-in)
-- and, on each OD, the GPS accuracy / distance to the site / verdict at OD out and OD in.
-- Additive and idempotent.
--
-- Apply with: node scripts/apply-migration.mjs 20261209150000_on_duty_location_policy --apply

IF OBJECT_ID(N'dbo.OnDutyPolicy', N'U') IS NULL CREATE TABLE [dbo].[OnDutyPolicy] ([id] INT NOT NULL IDENTITY(1,1), [companyId] INT NOT NULL, [geoMode] NVARCHAR(10) NOT NULL CONSTRAINT [OnDutyPolicy_geoMode_df] DEFAULT 'OFF', [requireLocation] BIT NOT NULL CONSTRAINT [OnDutyPolicy_requireLocation_df] DEFAULT 0, [toleranceM] INT NOT NULL CONSTRAINT [OnDutyPolicy_toleranceM_df] DEFAULT 100, [maxAccuracyM] INT NOT NULL CONSTRAINT [OnDutyPolicy_maxAccuracyM_df] DEFAULT 200, [startCountsAsCheckIn] BIT NOT NULL CONSTRAINT [OnDutyPolicy_startCountsAsCheckIn_df] DEFAULT 0, [isActive] BIT NOT NULL CONSTRAINT [OnDutyPolicy_isActive_df] DEFAULT 1, [createdAt] DATETIME2 NOT NULL CONSTRAINT [OnDutyPolicy_createdAt_df] DEFAULT CURRENT_TIMESTAMP, [updatedAt] DATETIME2 NOT NULL, CONSTRAINT [OnDutyPolicy_pkey] PRIMARY KEY CLUSTERED ([id]), CONSTRAINT [OnDutyPolicy_companyId_key] UNIQUE NONCLUSTERED ([companyId]));

IF COL_LENGTH('dbo.OnDutyRequest', 'startAccuracyM') IS NULL ALTER TABLE [dbo].[OnDutyRequest] ADD [startAccuracyM] FLOAT NULL;
IF COL_LENGTH('dbo.OnDutyRequest', 'endAccuracyM') IS NULL ALTER TABLE [dbo].[OnDutyRequest] ADD [endAccuracyM] FLOAT NULL;
IF COL_LENGTH('dbo.OnDutyRequest', 'startDistanceM') IS NULL ALTER TABLE [dbo].[OnDutyRequest] ADD [startDistanceM] INT NULL;
IF COL_LENGTH('dbo.OnDutyRequest', 'endDistanceM') IS NULL ALTER TABLE [dbo].[OnDutyRequest] ADD [endDistanceM] INT NULL;
IF COL_LENGTH('dbo.OnDutyRequest', 'startGeo') IS NULL ALTER TABLE [dbo].[OnDutyRequest] ADD [startGeo] NVARCHAR(16) NULL;
IF COL_LENGTH('dbo.OnDutyRequest', 'endGeo') IS NULL ALTER TABLE [dbo].[OnDutyRequest] ADD [endGeo] NVARCHAR(16) NULL;
