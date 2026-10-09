-- Leave Entry: record who keyed a leave in on an employee's behalf (HR_ENTRY /
-- HR_EDIT). Hand-scoped, idempotent, nullable columns only — the live DB has
-- drifted from migration history, so this file adds just these two columns.
-- No BEGIN TRY/CATCH: scripts/apply-migration.mjs runs each statement in its
-- own transaction.

IF COL_LENGTH('dbo.LeaveApplication', 'entryMode') IS NULL
    ALTER TABLE [dbo].[LeaveApplication] ADD [entryMode] NVARCHAR(12);

IF COL_LENGTH('dbo.LeaveApplication', 'createdByUserId') IS NULL
    ALTER TABLE [dbo].[LeaveApplication] ADD [createdByUserId] INT;
