-- 20261017170000_chat
--
-- In-app chat (ESS > Chat): groups created by reporting managers / HR /
-- Admin with any employees as members, plus one-to-one direct messages.
-- Members are logins (User ids) since only a login can read or post;
-- HR / Admin see every GROUP without a member row (enforced in src/lib/chat.ts).
-- Unread = messages after the member's lastReadAt. Attachments are stored
-- through src/lib/file-storage.ts under uploads/chat/<groupId>/.
-- Additive and idempotent.
--
-- Apply with: node scripts/apply-migration.mjs 20261017170000_chat --apply
-- (each statement runs on its own; the runner splits on ';').

IF OBJECT_ID('dbo.ChatGroup', 'U') IS NULL
CREATE TABLE [dbo].[ChatGroup] (
    [id] INT IDENTITY(1,1) NOT NULL,
    [companyId] INT NOT NULL,
    [kind] NVARCHAR(10) NOT NULL CONSTRAINT [ChatGroup_kind_df] DEFAULT 'GROUP',
    [name] NVARCHAR(120) NULL,
    [description] NVARCHAR(500) NULL,
    [directKey] NVARCHAR(40) NULL,
    [createdByUserId] INT NOT NULL,
    [isArchived] BIT NOT NULL CONSTRAINT [ChatGroup_isArchived_df] DEFAULT 0,
    [lastMessageAt] DATETIME2 NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ChatGroup_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [ChatGroup_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [ChatGroup_pkey] PRIMARY KEY CLUSTERED ([id])
);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ChatGroup_directKey_key' AND object_id = OBJECT_ID('dbo.ChatGroup'))
    CREATE UNIQUE NONCLUSTERED INDEX [ChatGroup_directKey_key] ON [dbo].[ChatGroup]([directKey]) WHERE [directKey] IS NOT NULL;

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ChatGroup_companyId_isArchived_idx' AND object_id = OBJECT_ID('dbo.ChatGroup'))
    CREATE NONCLUSTERED INDEX [ChatGroup_companyId_isArchived_idx] ON [dbo].[ChatGroup]([companyId], [isArchived]);

IF OBJECT_ID('dbo.ChatGroupMember', 'U') IS NULL
CREATE TABLE [dbo].[ChatGroupMember] (
    [id] INT IDENTITY(1,1) NOT NULL,
    [groupId] INT NOT NULL,
    [userId] INT NOT NULL,
    [role] NVARCHAR(10) NOT NULL CONSTRAINT [ChatGroupMember_role_df] DEFAULT 'MEMBER',
    [addedByUserId] INT NULL,
    [lastReadAt] DATETIME2 NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ChatGroupMember_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [ChatGroupMember_pkey] PRIMARY KEY CLUSTERED ([id])
);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ChatGroupMember_groupId_userId_key' AND object_id = OBJECT_ID('dbo.ChatGroupMember'))
    CREATE UNIQUE NONCLUSTERED INDEX [ChatGroupMember_groupId_userId_key] ON [dbo].[ChatGroupMember]([groupId], [userId]);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ChatGroupMember_userId_idx' AND object_id = OBJECT_ID('dbo.ChatGroupMember'))
    CREATE NONCLUSTERED INDEX [ChatGroupMember_userId_idx] ON [dbo].[ChatGroupMember]([userId]);

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'ChatGroupMember_groupId_fkey')
    ALTER TABLE [dbo].[ChatGroupMember] ADD CONSTRAINT [ChatGroupMember_groupId_fkey] FOREIGN KEY ([groupId]) REFERENCES [dbo].[ChatGroup]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

IF OBJECT_ID('dbo.ChatMessage', 'U') IS NULL
CREATE TABLE [dbo].[ChatMessage] (
    [id] INT IDENTITY(1,1) NOT NULL,
    [groupId] INT NOT NULL,
    [senderUserId] INT NOT NULL,
    [body] NVARCHAR(MAX) NULL,
    [attachmentPath] NVARCHAR(500) NULL,
    [attachmentName] NVARCHAR(255) NULL,
    [attachmentType] NVARCHAR(100) NULL,
    [attachmentSize] INT NULL,
    [editedAt] DATETIME2 NULL,
    [deletedAt] DATETIME2 NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ChatMessage_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [ChatMessage_pkey] PRIMARY KEY CLUSTERED ([id])
);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ChatMessage_groupId_id_idx' AND object_id = OBJECT_ID('dbo.ChatMessage'))
    CREATE NONCLUSTERED INDEX [ChatMessage_groupId_id_idx] ON [dbo].[ChatMessage]([groupId], [id]);

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'ChatMessage_groupId_fkey')
    ALTER TABLE [dbo].[ChatMessage] ADD CONSTRAINT [ChatMessage_groupId_fkey] FOREIGN KEY ([groupId]) REFERENCES [dbo].[ChatGroup]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
