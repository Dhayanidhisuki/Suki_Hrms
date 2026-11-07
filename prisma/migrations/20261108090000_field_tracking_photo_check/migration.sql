-- 20261108090000_field_tracking_photo_check
--
-- Workforce › Field Tracking and the punch photo check.
--   * Employee.locationTrackingEnabled / locationConsentAt: who is tracked,
--     and when they agreed. Location is recorded only while both are set and
--     the employee is on duty (between punch-in and punch-out).
--   * EmployeeFaceTemplate: cached face embedding of each profile photo
--     (encrypted by the app), recomputed when the photo changes.
--   * AttendanceSourceDay.in/outPhotoCheck + Score: result of comparing the
--     punch selfie with the profile photo. The punch is never blocked.
--   * LocationPing: GPS positions recorded on duty.
--   * Permissions workforce.tracking.view (see maps / Day 360) and
--     workforce.tracking.manage (choose who is tracked). Grant them to roles
--     with scripts/grant-tracking-permissions.mjs.
--
-- Additive and idempotent. Requires 20261107120000_security_hardening.
-- Apply with: node scripts/apply-migration.mjs 20261108090000_field_tracking_photo_check --apply

IF COL_LENGTH('dbo.Employee', 'locationTrackingEnabled') IS NULL
    ALTER TABLE [dbo].[Employee] ADD [locationTrackingEnabled] BIT NOT NULL CONSTRAINT [Employee_locationTrackingEnabled_df] DEFAULT 0;

IF COL_LENGTH('dbo.Employee', 'locationConsentAt') IS NULL
    ALTER TABLE [dbo].[Employee] ADD [locationConsentAt] DATETIME2 NULL;

IF OBJECT_ID('dbo.EmployeeFaceTemplate', 'U') IS NULL
    CREATE TABLE [dbo].[EmployeeFaceTemplate] (
        [id] INT NOT NULL IDENTITY(1,1),
        [employeeId] INT NOT NULL,
        [embedding] NVARCHAR(MAX) NOT NULL,
        [source] NVARCHAR(500) NOT NULL,
        [updatedAt] DATETIME2 NOT NULL,
        CONSTRAINT [EmployeeFaceTemplate_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [EmployeeFaceTemplate_employeeId_key] UNIQUE NONCLUSTERED ([employeeId]),
        CONSTRAINT [EmployeeFaceTemplate_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION
    );

IF COL_LENGTH('dbo.AttendanceSourceDay', 'inPhotoCheck') IS NULL
    ALTER TABLE [dbo].[AttendanceSourceDay] ADD [inPhotoCheck] NVARCHAR(12) NULL;

IF COL_LENGTH('dbo.AttendanceSourceDay', 'inPhotoScore') IS NULL
    ALTER TABLE [dbo].[AttendanceSourceDay] ADD [inPhotoScore] FLOAT NULL;

IF COL_LENGTH('dbo.AttendanceSourceDay', 'outPhotoCheck') IS NULL
    ALTER TABLE [dbo].[AttendanceSourceDay] ADD [outPhotoCheck] NVARCHAR(12) NULL;

IF COL_LENGTH('dbo.AttendanceSourceDay', 'outPhotoScore') IS NULL
    ALTER TABLE [dbo].[AttendanceSourceDay] ADD [outPhotoScore] FLOAT NULL;

IF OBJECT_ID('dbo.LocationPing', 'U') IS NULL
    CREATE TABLE [dbo].[LocationPing] (
        [id] INT NOT NULL IDENTITY(1,1),
        [companyId] INT NOT NULL,
        [employeeId] INT NOT NULL,
        [recordedAt] DATETIME2 NOT NULL,
        [latitude] FLOAT NOT NULL,
        [longitude] FLOAT NOT NULL,
        [accuracyM] FLOAT NULL,
        [source] NVARCHAR(20) NOT NULL CONSTRAINT [LocationPing_source_df] DEFAULT 'duty',
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [LocationPing_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT [LocationPing_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [LocationPing_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION
    );

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'LocationPing_employeeId_recordedAt_idx' AND object_id = OBJECT_ID('dbo.LocationPing'))
    CREATE NONCLUSTERED INDEX [LocationPing_employeeId_recordedAt_idx] ON [dbo].[LocationPing]([employeeId], [recordedAt]);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'LocationPing_companyId_recordedAt_idx' AND object_id = OBJECT_ID('dbo.LocationPing'))
    CREATE NONCLUSTERED INDEX [LocationPing_companyId_recordedAt_idx] ON [dbo].[LocationPing]([companyId], [recordedAt]);

IF NOT EXISTS (SELECT 1 FROM [dbo].[Permission] WHERE [code] = 'workforce.tracking.view')
    INSERT INTO [dbo].[Permission] ([code], [module], [submodule], [page], [action], [description], [isActive], [createdAt], [updatedAt])
    VALUES ('workforce.tracking.view', 'workforce', 'tracking', NULL, 'view', 'See field employees on the map: live position, the day route, km travelled (Day 360)', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

IF NOT EXISTS (SELECT 1 FROM [dbo].[Permission] WHERE [code] = 'workforce.tracking.manage')
    INSERT INTO [dbo].[Permission] ([code], [module], [submodule], [page], [action], [description], [isActive], [createdAt], [updatedAt])
    VALUES ('workforce.tracking.manage', 'workforce', 'tracking', NULL, 'manage', 'Choose which employees are location-tracked while on duty', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
