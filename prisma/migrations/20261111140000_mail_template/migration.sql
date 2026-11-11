-- 20261111140000_mail_template
--
-- MailTemplate: a company's own wording for each system mail trigger
-- (recruitment, visitor passes, password reset, requisition approvals),
-- edited in Masters → Mail Templates. No row means the built-in wording.
-- Platform notification events keep using NotificationTemplate.
--
-- Additive and idempotent: creates one new table, touches nothing else.
-- Apply with: node scripts/apply-migration.mjs 20261111140000_mail_template --apply

IF OBJECT_ID('dbo.MailTemplate', 'U') IS NULL
    CREATE TABLE [dbo].[MailTemplate] (
        [id]              INT            IDENTITY(1,1) NOT NULL,
        [companyId]       INT            NOT NULL,
        [triggerCode]     NVARCHAR(60)   NOT NULL,
        [isEnabled]       BIT            NOT NULL CONSTRAINT [MailTemplate_isEnabled_df] DEFAULT 1,
        [subject]         NVARCHAR(300)  NOT NULL,
        [heading]         NVARCHAR(120)  NOT NULL,
        [body]            NVARCHAR(MAX)  NOT NULL,
        [cc]              NVARCHAR(500)  NULL,
        [bcc]             NVARCHAR(500)  NULL,
        [ccEmployeeIds]   NVARCHAR(500)  NULL,
        [bccEmployeeIds]  NVARCHAR(500)  NULL,
        [updatedByUserId] INT            NULL,
        [createdAt]       DATETIME2      NOT NULL CONSTRAINT [MailTemplate_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        [updatedAt]       DATETIME2      NOT NULL,
        CONSTRAINT [MailTemplate_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [MailTemplate_companyId_triggerCode_key] UNIQUE NONCLUSTERED ([companyId], [triggerCode])
    );
