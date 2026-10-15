-- 20261015120000_per_company_attendance_source_toggles
--
-- Per-company control over which attendance capture methods contribute:
-- biometric device sync and mobile app sync default ON (every existing
-- company already runs on one or both today — this only ever lets a
-- superadmin turn one OFF later, default behavior is unchanged), alongside
-- the existing hrmsAttendancePunchEnabled (default OFF).

ALTER TABLE [dbo].[Company] ADD [biometricSyncEnabled] BIT NOT NULL CONSTRAINT [DF_Company_biometricSyncEnabled] DEFAULT 1;
ALTER TABLE [dbo].[Company] ADD [appSyncEnabled] BIT NOT NULL CONSTRAINT [DF_Company_appSyncEnabled] DEFAULT 1;
