-- 20261114120000_document_templates
--
-- Document Templates (Masters → Communication → Document Templates):
--   DocumentBranding   — the letterhead every generated document prints, per
--                        company (logo, name/address block, signatory,
--                        signature, seal, footer, reference prefix, optional
--                        letterhead artwork). Empty columns fall back to
--                        MailBranding, then to the Company record.
--   DocumentTemplate   — editable, versioned wording of a letter (sections,
--                        placeholders, per-designation variants) or the
--                        settings of a form. No published row → the uploaded
--                        PDF (DocumentTemplateFile) or the built-in layout.
--   MailAttachmentRule — which documents a mail trigger attaches.
--
-- Additive and idempotent: creates three new tables, touches nothing else.
-- Apply with: node scripts/apply-migration.mjs 20261114120000_document_templates --apply

IF OBJECT_ID('dbo.DocumentBranding', 'U') IS NULL
    CREATE TABLE [dbo].[DocumentBranding] (
        [id]                 INT            IDENTITY(1,1) NOT NULL,
        [companyId]          INT            NOT NULL,
        [logoFilePath]       NVARCHAR(500)  NULL,
        [showLogo]           BIT            NOT NULL CONSTRAINT [DocumentBranding_showLogo_df] DEFAULT 1,
        [accentColor]        NVARCHAR(9)    NULL,
        [headerName]         NVARCHAR(150)  NULL,
        [headerAddress]      NVARCHAR(500)  NULL,
        [headerPhone]        NVARCHAR(30)   NULL,
        [headerEmail]        NVARCHAR(120)  NULL,
        [website]            NVARCHAR(120)  NULL,
        [cin]                NVARCHAR(40)   NULL,
        [signatoryName]      NVARCHAR(100)  NULL,
        [signatoryTitle]     NVARCHAR(100)  NULL,
        [signatureFilePath]  NVARCHAR(500)  NULL,
        [sealFilePath]       NVARCHAR(500)  NULL,
        [footerNote]         NVARCHAR(300)  NULL,
        [showFooter]         BIT            NOT NULL CONSTRAINT [DocumentBranding_showFooter_df] DEFAULT 1,
        [refPrefix]          NVARCHAR(30)   NULL,
        [letterheadFilePath] NVARCHAR(500)  NULL,
        [letterheadTopPt]    INT            NULL,
        [letterheadBottomPt] INT            NULL,
        [updatedByUserId]    INT            NULL,
        [createdAt]          DATETIME2      NOT NULL CONSTRAINT [DocumentBranding_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        [updatedAt]          DATETIME2      NOT NULL,
        CONSTRAINT [DocumentBranding_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [DocumentBranding_companyId_key] UNIQUE NONCLUSTERED ([companyId])
    );

IF OBJECT_ID('dbo.DocumentTemplate', 'U') IS NULL
    CREATE TABLE [dbo].[DocumentTemplate] (
        [id]                INT            IDENTITY(1,1) NOT NULL,
        [companyId]         INT            NOT NULL,
        [docType]           NVARCHAR(40)   NOT NULL,
        [versionNo]         INT            NOT NULL CONSTRAINT [DocumentTemplate_versionNo_df] DEFAULT 1,
        [status]            NVARCHAR(12)   NOT NULL CONSTRAINT [DocumentTemplate_status_df] DEFAULT 'Draft',
        [title]             NVARCHAR(150)  NOT NULL,
        [contentJson]       NVARCHAR(MAX)  NOT NULL,
        [sourceFileName]    NVARCHAR(200)  NULL,
        [effectiveFrom]     DATETIME2      NULL,
        [effectiveTo]       DATETIME2      NULL,
        [publishedAt]       DATETIME2      NULL,
        [publishedByUserId] INT            NULL,
        [updatedByUserId]   INT            NULL,
        [createdAt]         DATETIME2      NOT NULL CONSTRAINT [DocumentTemplate_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        [updatedAt]         DATETIME2      NOT NULL,
        CONSTRAINT [DocumentTemplate_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [DocumentTemplate_companyId_docType_versionNo_key] UNIQUE NONCLUSTERED ([companyId], [docType], [versionNo])
    );

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'DocumentTemplate_companyId_docType_status_idx' AND object_id = OBJECT_ID('dbo.DocumentTemplate'))
    CREATE NONCLUSTERED INDEX [DocumentTemplate_companyId_docType_status_idx] ON [dbo].[DocumentTemplate] ([companyId], [docType], [status]);

IF OBJECT_ID('dbo.MailAttachmentRule', 'U') IS NULL
    CREATE TABLE [dbo].[MailAttachmentRule] (
        [id]              INT            IDENTITY(1,1) NOT NULL,
        [companyId]       INT            NOT NULL,
        [triggerCode]     NVARCHAR(60)   NOT NULL,
        [docTypes]        NVARCHAR(300)  NOT NULL,
        [onFailure]       NVARCHAR(10)   NOT NULL CONSTRAINT [MailAttachmentRule_onFailure_df] DEFAULT 'BLOCK',
        [isEnabled]       BIT            NOT NULL CONSTRAINT [MailAttachmentRule_isEnabled_df] DEFAULT 1,
        [updatedByUserId] INT            NULL,
        [createdAt]       DATETIME2      NOT NULL CONSTRAINT [MailAttachmentRule_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        [updatedAt]       DATETIME2      NOT NULL,
        CONSTRAINT [MailAttachmentRule_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [MailAttachmentRule_companyId_triggerCode_key] UNIQUE NONCLUSTERED ([companyId], [triggerCode])
    );
