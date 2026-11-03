-- 20261103100000_employee_attendance_site
--
-- Web attendance geofence: the Sites (Masters > Sites, which already carry
-- latitude / longitude / radiusMeters) an employee may punch in / out from on
-- the web. An employee with no rows here is not location-checked; with one or
-- more rows the web punch is accepted only within one of those sites.
-- Additive and idempotent — a new table only, no existing table changes.
--
-- Apply with: node scripts/apply-migration.mjs 20261103100000_employee_attendance_site --apply

IF OBJECT_ID('dbo.EmployeeAttendanceSite', 'U') IS NULL
    CREATE TABLE [dbo].[EmployeeAttendanceSite] (
        [id] INT NOT NULL IDENTITY(1,1),
        [employeeId] INT NOT NULL,
        [siteId] INT NOT NULL,
        [createdByUserId] INT NULL,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [EmployeeAttendanceSite_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT [EmployeeAttendanceSite_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [EmployeeAttendanceSite_employeeId_siteId_key] UNIQUE NONCLUSTERED ([employeeId], [siteId]),
        CONSTRAINT [EmployeeAttendanceSite_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION,
        CONSTRAINT [EmployeeAttendanceSite_siteId_fkey] FOREIGN KEY ([siteId]) REFERENCES [dbo].[Site]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION
    );

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'EmployeeAttendanceSite_siteId_idx' AND object_id = OBJECT_ID('dbo.EmployeeAttendanceSite'))
    CREATE NONCLUSTERED INDEX [EmployeeAttendanceSite_siteId_idx] ON [dbo].[EmployeeAttendanceSite]([siteId]);
