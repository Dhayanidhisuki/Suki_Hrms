-- 20261116120000_fingerprint_enrollment
--
-- Fingerprint setup for punching from the mobile app, same flow as face
-- photos (FaceEnrollment) but in one table:
--   * FingerprintEnrollment: one fingerprint setup per row. Status pending |
--     approved (in use, at most one per employee) | rejected | replaced |
--     withdrawn | removed. The fingerprint stays on the phone; the row keeps
--     which phone (deviceId, platform, optional publicKey), consent, HR
--     review, and the change request / HR "allow once" columns.
--
-- Additive and idempotent. Requires 20261110120000_face_enrollment (same flow;
-- no foreign key to it).
-- Apply with: node scripts/apply-migration.mjs 20261116120000_fingerprint_enrollment --apply

IF OBJECT_ID('dbo.FingerprintEnrollment', 'U') IS NULL
    CREATE TABLE [dbo].[FingerprintEnrollment] (
        [id] INT NOT NULL IDENTITY(1,1),
        [companyId] INT NOT NULL,
        [employeeId] INT NOT NULL,
        [status] NVARCHAR(12) NOT NULL CONSTRAINT [FingerprintEnrollment_status_df] DEFAULT 'pending',
        [origin] NVARCHAR(12) NOT NULL,
        [consentAt] DATETIME2 NULL,
        [deviceId] NVARCHAR(200) NULL,
        [deviceName] NVARCHAR(200) NULL,
        [platform] NVARCHAR(12) NULL,
        [publicKey] NVARCHAR(MAX) NULL,
        [submittedById] INT NULL,
        [submittedAt] DATETIME2 NOT NULL CONSTRAINT [FingerprintEnrollment_submittedAt_df] DEFAULT CURRENT_TIMESTAMP,
        [reviewedById] INT NULL,
        [reviewedAt] DATETIME2 NULL,
        [reviewNote] NVARCHAR(500) NULL,
        [hrCheckedAt] DATETIME2 NULL,
        [hrCheckedById] INT NULL,
        [updateRequestedAt] DATETIME2 NULL,
        [updateRequestNote] NVARCHAR(300) NULL,
        [updateAllowedUntil] DATETIME2 NULL,
        [updateAllowedById] INT NULL,
        [updatedAt] DATETIME2 NOT NULL CONSTRAINT [FingerprintEnrollment_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT [FingerprintEnrollment_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [FingerprintEnrollment_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION
    );

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'FingerprintEnrollment_companyId_status_idx' AND object_id = OBJECT_ID('dbo.FingerprintEnrollment'))
    CREATE NONCLUSTERED INDEX [FingerprintEnrollment_companyId_status_idx] ON [dbo].[FingerprintEnrollment]([companyId], [status]);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'FingerprintEnrollment_employeeId_status_idx' AND object_id = OBJECT_ID('dbo.FingerprintEnrollment'))
    CREATE NONCLUSTERED INDEX [FingerprintEnrollment_employeeId_status_idx] ON [dbo].[FingerprintEnrollment]([employeeId], [status]);
