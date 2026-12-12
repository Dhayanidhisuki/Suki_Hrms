-- 20261212170000_announcement_acknowledgement
--
-- Announcement acknowledgement:
--   * Announcement: acknowledgement mode (NONE | REQUESTED | REQUIRED), the
--     agreement line, a due date, translations and recorded voice notes.
--   * AnnouncementAcknowledgement: one permanent row per employee and
--     announcement — what was agreed (content fingerprint + exact line), when,
--     in which language, whether it was listened to, and from where.
-- Additive and idempotent; existing announcements default to NONE.
--
-- Apply with: node scripts/apply-migration.mjs 20261212170000_announcement_acknowledgement --apply

IF COL_LENGTH('dbo.Announcement', 'ackMode') IS NULL
    ALTER TABLE [dbo].[Announcement] ADD [ackMode] NVARCHAR(12) NOT NULL CONSTRAINT [Announcement_ackMode_df] DEFAULT 'NONE';
IF COL_LENGTH('dbo.Announcement', 'ackText') IS NULL
    ALTER TABLE [dbo].[Announcement] ADD [ackText] NVARCHAR(1000) NULL;
IF COL_LENGTH('dbo.Announcement', 'ackDueAt') IS NULL
    ALTER TABLE [dbo].[Announcement] ADD [ackDueAt] DATETIME2 NULL;
IF COL_LENGTH('dbo.Announcement', 'translationsJson') IS NULL
    ALTER TABLE [dbo].[Announcement] ADD [translationsJson] NVARCHAR(MAX) NULL;
IF COL_LENGTH('dbo.Announcement', 'voiceNotesJson') IS NULL
    ALTER TABLE [dbo].[Announcement] ADD [voiceNotesJson] NVARCHAR(MAX) NULL;

IF OBJECT_ID('dbo.AnnouncementAcknowledgement', 'U') IS NULL
    CREATE TABLE [dbo].[AnnouncementAcknowledgement] (
        [id] INT NOT NULL IDENTITY(1,1),
        [companyId] INT NOT NULL,
        [announcementId] INT NOT NULL,
        [employeeId] INT NOT NULL,
        [contentHash] NVARCHAR(64) NOT NULL,
        [ackText] NVARCHAR(1000) NOT NULL,
        [language] NVARCHAR(10) NOT NULL CONSTRAINT [AnnouncementAcknowledgement_language_df] DEFAULT 'en',
        [openedAt] DATETIME2 NULL,
        [acknowledgedAt] DATETIME2 NOT NULL CONSTRAINT [AnnouncementAcknowledgement_acknowledgedAt_df] DEFAULT CURRENT_TIMESTAMP,
        [secondsSpent] INT NULL,
        [listenedInFull] BIT NOT NULL CONSTRAINT [AnnouncementAcknowledgement_listenedInFull_df] DEFAULT 0,
        [listenSource] NVARCHAR(12) NULL,
        [channel] NVARCHAR(12) NOT NULL,
        [userAgent] NVARCHAR(500) NULL,
        [ipAddress] NVARCHAR(64) NULL,
        [userId] INT NULL,
        [assistedByName] NVARCHAR(150) NULL,
        [witnessName] NVARCHAR(150) NULL,
        [remarks] NVARCHAR(500) NULL,
        CONSTRAINT [AnnouncementAcknowledgement_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [AnnouncementAcknowledgement_announcementId_employeeId_key] UNIQUE NONCLUSTERED ([announcementId], [employeeId]),
        CONSTRAINT [AnnouncementAcknowledgement_announcementId_fkey] FOREIGN KEY ([announcementId]) REFERENCES [dbo].[Announcement]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION,
        CONSTRAINT [AnnouncementAcknowledgement_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION
    );

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'AnnouncementAcknowledgement_employeeId_idx')
    CREATE NONCLUSTERED INDEX [AnnouncementAcknowledgement_employeeId_idx] ON [dbo].[AnnouncementAcknowledgement]([employeeId]);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'AnnouncementAcknowledgement_companyId_acknowledgedAt_idx')
    CREATE NONCLUSTERED INDEX [AnnouncementAcknowledgement_companyId_acknowledgedAt_idx] ON [dbo].[AnnouncementAcknowledgement]([companyId], [acknowledgedAt]);
