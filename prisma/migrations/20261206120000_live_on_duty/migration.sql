-- 20261206120000_live_on_duty
--
-- Live On-Duty (Neo Heights): an employee who has checked in starts OD from
-- ESS during the day and ends it (or punches out while on it). The request
-- row carries the OD out / OD in times; durationType = 'live' marks it.
-- Additive and idempotent — five nullable columns and one index.
--
-- Apply with: node scripts/apply-migration.mjs 20261206120000_live_on_duty --apply

IF COL_LENGTH('dbo.OnDutyRequest', 'odOutAt') IS NULL
    ALTER TABLE [dbo].[OnDutyRequest] ADD [odOutAt] DATETIME2 NULL;
IF COL_LENGTH('dbo.OnDutyRequest', 'odInAt') IS NULL
    ALTER TABLE [dbo].[OnDutyRequest] ADD [odInAt] DATETIME2 NULL;
IF COL_LENGTH('dbo.OnDutyRequest', 'odEndedBy') IS NULL
    ALTER TABLE [dbo].[OnDutyRequest] ADD [odEndedBy] NVARCHAR(20) NULL;
IF COL_LENGTH('dbo.OnDutyRequest', 'endLatitude') IS NULL
    ALTER TABLE [dbo].[OnDutyRequest] ADD [endLatitude] FLOAT NULL;
IF COL_LENGTH('dbo.OnDutyRequest', 'endLongitude') IS NULL
    ALTER TABLE [dbo].[OnDutyRequest] ADD [endLongitude] FLOAT NULL;

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'OnDutyRequest_employeeId_fromDate_idx' AND object_id = OBJECT_ID('dbo.OnDutyRequest'))
    CREATE NONCLUSTERED INDEX [OnDutyRequest_employeeId_fromDate_idx] ON [dbo].[OnDutyRequest]([employeeId], [fromDate]);
