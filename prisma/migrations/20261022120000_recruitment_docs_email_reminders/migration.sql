-- 20261022120000_recruitment_docs_email_reminders
--
-- Recruitment BRD gap-fill, batch 4:
--   * DocumentType.expiryRequired
--   * CandidateDocument   — the stored file (storagePath/mimeType/fileSize), an
--                           expiry date, and the verifier's own remarks; the old
--                           status 'Re-upload' becomes 'Re-upload Required'.
--   * CommunicationLog    — errorMessage, attachmentName, triggeredBy, so a
--                           recruitment email is recorded as Sent or Failed with
--                           the reason, and what triggered it.
--   * OfferLetter.validUntil — offer lapses after this day (auto-expiry/reminder).
--   * RecruitmentReminderLog — one row per reminder sent, so the hourly job
--                           never repeats a reminder.
-- Additive and idempotent. NOT APPLIED — run only when approved:
--
-- Apply with: npx prisma migrate deploy
--         or: node scripts/apply-migration.mjs 20261022120000_recruitment_docs_email_reminders --apply
--
-- The data update runs through EXEC so SQL Server compiles it only after the
-- columns it touches exist (same reason as 20261021100000_petrol_claim).

/* ------------------------------------------------------------ DocumentType */

IF COL_LENGTH('dbo.DocumentType', 'expiryRequired') IS NULL
    ALTER TABLE [dbo].[DocumentType] ADD [expiryRequired] BIT NOT NULL CONSTRAINT [DocumentType_expiryRequired_df] DEFAULT 0;

/* ------------------------------------------------------------ CandidateDocument */

IF COL_LENGTH('dbo.CandidateDocument', 'verifierRemarks') IS NULL
    ALTER TABLE [dbo].[CandidateDocument] ADD [verifierRemarks] NVARCHAR(500) NULL;

IF COL_LENGTH('dbo.CandidateDocument', 'storagePath') IS NULL
    ALTER TABLE [dbo].[CandidateDocument] ADD [storagePath] NVARCHAR(500) NULL;

IF COL_LENGTH('dbo.CandidateDocument', 'mimeType') IS NULL
    ALTER TABLE [dbo].[CandidateDocument] ADD [mimeType] NVARCHAR(100) NULL;

IF COL_LENGTH('dbo.CandidateDocument', 'fileSize') IS NULL
    ALTER TABLE [dbo].[CandidateDocument] ADD [fileSize] INT NULL;

IF COL_LENGTH('dbo.CandidateDocument', 'expiryDate') IS NULL
    ALTER TABLE [dbo].[CandidateDocument] ADD [expiryDate] DATE NULL;

-- 'Re-upload' is now spelled out.
EXEC('UPDATE [dbo].[CandidateDocument] SET [status] = ''Re-upload Required'' WHERE [status] = ''Re-upload''');

/* ------------------------------------------------------------ CommunicationLog */

IF COL_LENGTH('dbo.CommunicationLog', 'errorMessage') IS NULL
    ALTER TABLE [dbo].[CommunicationLog] ADD [errorMessage] NVARCHAR(500) NULL;

IF COL_LENGTH('dbo.CommunicationLog', 'attachmentName') IS NULL
    ALTER TABLE [dbo].[CommunicationLog] ADD [attachmentName] NVARCHAR(200) NULL;

IF COL_LENGTH('dbo.CommunicationLog', 'triggeredBy') IS NULL
    ALTER TABLE [dbo].[CommunicationLog] ADD [triggeredBy] NVARCHAR(20) NULL;

/* ------------------------------------------------------------ OfferLetter */

IF COL_LENGTH('dbo.OfferLetter', 'validUntil') IS NULL
    ALTER TABLE [dbo].[OfferLetter] ADD [validUntil] DATE NULL;

/* ------------------------------------------------------------ RecruitmentReminderLog */

IF OBJECT_ID('dbo.RecruitmentReminderLog', 'U') IS NULL
CREATE TABLE [dbo].[RecruitmentReminderLog] (
    [id] INT IDENTITY(1,1) NOT NULL,
    [kind] NVARCHAR(40) NOT NULL,
    [entityType] NVARCHAR(30) NOT NULL,
    [entityId] INT NOT NULL,
    [forDate] DATE NOT NULL,
    [sentAt] DATETIME2 NOT NULL CONSTRAINT [RecruitmentReminderLog_sentAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [RecruitmentReminderLog_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [RecruitmentReminderLog_kind_entityId_forDate_key] UNIQUE NONCLUSTERED ([kind], [entityId], [forDate])
);
