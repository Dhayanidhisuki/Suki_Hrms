-- 20261110120000_face_enrollment
--
-- Multi-photo face enrollment for the punch photo check.
--   * Employee.faceConsentAt: when the employee agreed to keep face photos.
--   * FaceEnrollment: one set of face photos (front, left, right, up, down)
--     sent by the employee from ESS or captured by HR in person. A first
--     set from ESS waits for HR; a later set is approved without HR only if
--     it matches the photos already in use.
--   * EmployeeFaceSample: the face embedding (and a small review photo) of
--     each photo in a set, encrypted by the app. Only the approved set is
--     used for matching; other sets' samples are deleted.
--   * AttendanceSourceDay.in/outPhotoMatch: which photo the punch matched
--     best (a pose, "auto", or "profile" when nothing is enrolled yet).
--   * Permission workforce.face.manage: review and enroll face photos. Grant
--     it with scripts/grant-face-permissions.mjs.
--
-- Additive and idempotent. Requires 20261108090000_field_tracking_photo_check.
-- Apply with: node scripts/apply-migration.mjs 20261110120000_face_enrollment --apply

IF COL_LENGTH('dbo.Employee', 'faceConsentAt') IS NULL
    ALTER TABLE [dbo].[Employee] ADD [faceConsentAt] DATETIME2 NULL;

IF OBJECT_ID('dbo.FaceEnrollment', 'U') IS NULL
    CREATE TABLE [dbo].[FaceEnrollment] (
        [id] INT NOT NULL IDENTITY(1,1),
        [companyId] INT NOT NULL,
        [employeeId] INT NOT NULL,
        [status] NVARCHAR(12) NOT NULL CONSTRAINT [FaceEnrollment_status_df] DEFAULT 'pending',
        [origin] NVARCHAR(12) NOT NULL,
        [consistency] FLOAT NULL,
        [galleryScore] FLOAT NULL,
        [autoApproved] BIT NOT NULL CONSTRAINT [FaceEnrollment_autoApproved_df] DEFAULT 0,
        [submittedById] INT NULL,
        [submittedAt] DATETIME2 NOT NULL CONSTRAINT [FaceEnrollment_submittedAt_df] DEFAULT CURRENT_TIMESTAMP,
        [reviewedById] INT NULL,
        [reviewedAt] DATETIME2 NULL,
        [reviewNote] NVARCHAR(500) NULL,
        CONSTRAINT [FaceEnrollment_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [FaceEnrollment_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION
    );

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'FaceEnrollment_companyId_status_idx' AND object_id = OBJECT_ID('dbo.FaceEnrollment'))
    CREATE NONCLUSTERED INDEX [FaceEnrollment_companyId_status_idx] ON [dbo].[FaceEnrollment]([companyId], [status]);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'FaceEnrollment_employeeId_status_idx' AND object_id = OBJECT_ID('dbo.FaceEnrollment'))
    CREATE NONCLUSTERED INDEX [FaceEnrollment_employeeId_status_idx] ON [dbo].[FaceEnrollment]([employeeId], [status]);

IF OBJECT_ID('dbo.EmployeeFaceSample', 'U') IS NULL
    CREATE TABLE [dbo].[EmployeeFaceSample] (
        [id] INT NOT NULL IDENTITY(1,1),
        [employeeId] INT NOT NULL,
        [enrollmentId] INT NOT NULL,
        [pose] NVARCHAR(12) NOT NULL,
        [embedding] NVARCHAR(MAX) NOT NULL,
        [photo] NVARCHAR(MAX) NULL,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [EmployeeFaceSample_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT [EmployeeFaceSample_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [EmployeeFaceSample_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION,
        CONSTRAINT [EmployeeFaceSample_enrollmentId_fkey] FOREIGN KEY ([enrollmentId]) REFERENCES [dbo].[FaceEnrollment]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION
    );

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'EmployeeFaceSample_employeeId_idx' AND object_id = OBJECT_ID('dbo.EmployeeFaceSample'))
    CREATE NONCLUSTERED INDEX [EmployeeFaceSample_employeeId_idx] ON [dbo].[EmployeeFaceSample]([employeeId]);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'EmployeeFaceSample_enrollmentId_idx' AND object_id = OBJECT_ID('dbo.EmployeeFaceSample'))
    CREATE NONCLUSTERED INDEX [EmployeeFaceSample_enrollmentId_idx] ON [dbo].[EmployeeFaceSample]([enrollmentId]);

IF COL_LENGTH('dbo.AttendanceSourceDay', 'inPhotoMatch') IS NULL
    ALTER TABLE [dbo].[AttendanceSourceDay] ADD [inPhotoMatch] NVARCHAR(12) NULL;

IF COL_LENGTH('dbo.AttendanceSourceDay', 'outPhotoMatch') IS NULL
    ALTER TABLE [dbo].[AttendanceSourceDay] ADD [outPhotoMatch] NVARCHAR(12) NULL;

IF NOT EXISTS (SELECT 1 FROM [dbo].[Permission] WHERE [code] = 'workforce.face.manage')
    INSERT INTO [dbo].[Permission] ([code], [module], [submodule], [page], [action], [description], [isActive], [createdAt], [updatedAt])
    VALUES ('workforce.face.manage', 'workforce', 'face', NULL, 'manage', 'Review, approve and capture employee face photos for the punch photo check', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
