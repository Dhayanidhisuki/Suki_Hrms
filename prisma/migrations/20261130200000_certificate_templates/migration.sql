-- 20261130200000_certificate_templates
--
-- Learning certificate templates and setup (Masters → Learning → Certificates):
-- templates (an editable built-in design, or the company's own PDF), which
-- template a course / program uses, and one setup row per company.
-- Additive and idempotent — three new tables and their indexes.
--
-- Apply with: node scripts/apply-migration.mjs 20261130200000_certificate_templates --apply

IF OBJECT_ID('dbo.CertificateTemplate', 'U') IS NULL
    CREATE TABLE [dbo].[CertificateTemplate] (
        [id] INT NOT NULL IDENTITY(1,1),
        [companyId] INT NOT NULL,
        [name] NVARCHAR(100) NOT NULL,
        [kind] NVARCHAR(20) NOT NULL,
        [style] NVARCHAR(20) NULL,
        [title] NVARCHAR(150) NULL,
        [introText] NVARCHAR(200) NULL,
        [completionText] NVARCHAR(200) NULL,
        [noteText] NVARCHAR(500) NULL,
        [filePath] NVARCHAR(500) NULL,
        [fileName] NVARCHAR(200) NULL,
        [isDefault] BIT NOT NULL CONSTRAINT [CertificateTemplate_isDefault_df] DEFAULT 0,
        [deletedAt] DATETIME2 NULL,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [CertificateTemplate_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        [updatedAt] DATETIME2 NOT NULL,
        CONSTRAINT [CertificateTemplate_pkey] PRIMARY KEY CLUSTERED ([id])
    );

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'CertificateTemplate_companyId_idx' AND object_id = OBJECT_ID('dbo.CertificateTemplate'))
    CREATE NONCLUSTERED INDEX [CertificateTemplate_companyId_idx] ON [dbo].[CertificateTemplate]([companyId]);

IF OBJECT_ID('dbo.CertificateTemplateAssignment', 'U') IS NULL
    CREATE TABLE [dbo].[CertificateTemplateAssignment] (
        [id] INT NOT NULL IDENTITY(1,1),
        [companyId] INT NOT NULL,
        [targetType] NVARCHAR(20) NOT NULL,
        [targetId] INT NOT NULL,
        [templateId] INT NOT NULL,
        CONSTRAINT [CertificateTemplateAssignment_pkey] PRIMARY KEY CLUSTERED ([id])
    );

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'CertificateTemplateAssignment_companyId_targetType_targetId_key' AND object_id = OBJECT_ID('dbo.CertificateTemplateAssignment'))
    CREATE UNIQUE NONCLUSTERED INDEX [CertificateTemplateAssignment_companyId_targetType_targetId_key] ON [dbo].[CertificateTemplateAssignment]([companyId], [targetType], [targetId]);

IF OBJECT_ID('dbo.CertificateSetting', 'U') IS NULL
    CREATE TABLE [dbo].[CertificateSetting] (
        [id] INT NOT NULL IDENTITY(1,1),
        [companyId] INT NOT NULL,
        [signatoryName] NVARCHAR(100) NULL,
        [signatoryTitle] NVARCHAR(100) NULL,
        [signaturePath] NVARCHAR(500) NULL,
        [showLogo] BIT NOT NULL CONSTRAINT [CertificateSetting_showLogo_df] DEFAULT 1,
        [showSeal] BIT NOT NULL CONSTRAINT [CertificateSetting_showSeal_df] DEFAULT 1,
        [numberFormat] NVARCHAR(40) NULL,
        [defaultValidityMonths] INT NULL,
        [updatedAt] DATETIME2 NOT NULL,
        CONSTRAINT [CertificateSetting_pkey] PRIMARY KEY CLUSTERED ([id])
    );

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'CertificateSetting_companyId_key' AND object_id = OBJECT_ID('dbo.CertificateSetting'))
    CREATE UNIQUE NONCLUSTERED INDEX [CertificateSetting_companyId_key] ON [dbo].[CertificateSetting]([companyId]);
