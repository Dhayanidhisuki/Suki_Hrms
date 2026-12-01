-- 20261201100000_certificate_certification
--
-- Which Certification Master entry a training certificate was issued for
-- (Learning → Certificates). Additive and idempotent — one new table.
--
-- Apply with: node scripts/apply-migration.mjs 20261201100000_certificate_certification --apply

IF OBJECT_ID('dbo.TrainingCertificateLink', 'U') IS NULL
    CREATE TABLE [dbo].[TrainingCertificateLink] (
        [id] INT NOT NULL IDENTITY(1,1),
        [companyId] INT NOT NULL,
        [certificateId] INT NOT NULL,
        [certificationId] INT NOT NULL,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [TrainingCertificateLink_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT [TrainingCertificateLink_pkey] PRIMARY KEY CLUSTERED ([id])
    );

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'TrainingCertificateLink_certificateId_key' AND object_id = OBJECT_ID('dbo.TrainingCertificateLink'))
    CREATE UNIQUE NONCLUSTERED INDEX [TrainingCertificateLink_certificateId_key] ON [dbo].[TrainingCertificateLink]([certificateId]);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'TrainingCertificateLink_companyId_certificationId_idx' AND object_id = OBJECT_ID('dbo.TrainingCertificateLink'))
    CREATE NONCLUSTERED INDEX [TrainingCertificateLink_companyId_certificationId_idx] ON [dbo].[TrainingCertificateLink]([companyId], [certificationId]);
