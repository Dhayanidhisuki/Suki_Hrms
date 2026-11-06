-- 20261023100000_mail_settings
--
-- Outgoing mail provider settings (SMTP / Microsoft 365) managed from
-- Admin > Email Configuration, so Recruitment and the other modules can send
-- mail without editing .env. Secrets are stored encrypted by the app.
-- Additive and idempotent. NOT APPLIED — run only when approved:
--
-- Apply with: node scripts/apply-migration.mjs 20261023100000_mail_settings --apply

-- One statement (the apply script splits on semicolons): no BEGIN / END block.
IF OBJECT_ID('dbo.MailSettings', 'U') IS NULL
    CREATE TABLE [dbo].[MailSettings] (
        [id] INT IDENTITY(1,1) NOT NULL,
        [companyId] INT NOT NULL,
        [provider] NVARCHAR(10) NOT NULL CONSTRAINT [MailSettings_provider_df] DEFAULT 'NONE',
        [fromName] NVARCHAR(100) NULL,
        [fromAddress] NVARCHAR(200) NULL,
        [smtpHost] NVARCHAR(200) NULL,
        [smtpPort] INT NULL,
        [smtpSecure] BIT NOT NULL CONSTRAINT [MailSettings_smtpSecure_df] DEFAULT 0,
        [smtpUser] NVARCHAR(200) NULL,
        [smtpPasswordEnc] NVARCHAR(MAX) NULL,
        [ms365TenantId] NVARCHAR(100) NULL,
        [ms365ClientId] NVARCHAR(100) NULL,
        [ms365ClientSecretEnc] NVARCHAR(MAX) NULL,
        [ms365Mailbox] NVARCHAR(200) NULL,
        [isActive] BIT NOT NULL CONSTRAINT [MailSettings_isActive_df] DEFAULT 0,
        [lastTestAt] DATETIME2 NULL,
        [lastTestOk] BIT NULL,
        [lastTestError] NVARCHAR(500) NULL,
        [updatedByUserId] INT NULL,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [MailSettings_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        [updatedAt] DATETIME2 NOT NULL,
        CONSTRAINT [MailSettings_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [MailSettings_companyId_key] UNIQUE NONCLUSTERED ([companyId])
    );
