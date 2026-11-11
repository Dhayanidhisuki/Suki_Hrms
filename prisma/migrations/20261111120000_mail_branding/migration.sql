-- 20261111120000_mail_branding
--
-- MailBranding: the look of every outgoing email, per company — header logo,
-- accent colours, signature and footer lines (Masters → Mail Templates).
-- Replaces the SUKI address / CIN / logo that were hard-coded in
-- src/lib/recruitment/email-layout.ts. Every column is optional; an empty one
-- falls back to the Company record.
--
-- Additive and idempotent: creates one new table, touches nothing else.
-- Apply with: node scripts/apply-migration.mjs 20261111120000_mail_branding --apply

IF OBJECT_ID('dbo.MailBranding', 'U') IS NULL
    CREATE TABLE [dbo].[MailBranding] (
        [id]              INT            IDENTITY(1,1) NOT NULL,
        [companyId]       INT            NOT NULL,
        [logoFilePath]    NVARCHAR(500)  NULL,
        [showLogo]        BIT            NOT NULL CONSTRAINT [MailBranding_showLogo_df] DEFAULT 1,
        [accentColor]     NVARCHAR(9)    NULL,
        [headingColor]    NVARCHAR(9)    NULL,
        [signatureName]   NVARCHAR(100)  NULL,
        [replyTo]         NVARCHAR(200)  NULL,
        [footerName]      NVARCHAR(150)  NULL,
        [footerAddress]   NVARCHAR(500)  NULL,
        [footerPhone]     NVARCHAR(30)   NULL,
        [footerEmail]     NVARCHAR(120)  NULL,
        [footerWebsite]   NVARCHAR(120)  NULL,
        [footerCin]       NVARCHAR(40)   NULL,
        [footerNote]      NVARCHAR(300)  NULL,
        [showFooter]      BIT            NOT NULL CONSTRAINT [MailBranding_showFooter_df] DEFAULT 1,
        [updatedByUserId] INT            NULL,
        [createdAt]       DATETIME2      NOT NULL CONSTRAINT [MailBranding_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        [updatedAt]       DATETIME2      NOT NULL,
        CONSTRAINT [MailBranding_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [MailBranding_companyId_key] UNIQUE NONCLUSTERED ([companyId])
    );
