-- 20261030100000_bank_mail_and_ess_self_edit
--
-- 1) Salary-credit mail to the bank: bank contacts (to / cc per bank), an
--    editable mail draft per company, and a log of every request sent.
-- 2) Company switch that lets employees edit their own full profile in ESS.
-- Additive and idempotent. NOT APPLIED — run only when approved:
--
-- Apply with: node scripts/apply-migration.mjs 20261030100000_bank_mail_and_ess_self_edit --apply

-- One statement per block (the apply script splits on semicolons): no BEGIN / END.
IF COL_LENGTH('dbo.Company', 'essSelfEditEnabled') IS NULL
    ALTER TABLE [dbo].[Company] ADD [essSelfEditEnabled] BIT NOT NULL CONSTRAINT [Company_essSelfEditEnabled_df] DEFAULT 0;

IF OBJECT_ID('dbo.BankMailContact', 'U') IS NULL
    CREATE TABLE [dbo].[BankMailContact] (
        [id] INT IDENTITY(1,1) NOT NULL,
        [companyId] INT NOT NULL,
        [bankName] NVARCHAR(100) NOT NULL,
        [toEmails] NVARCHAR(500) NOT NULL,
        [ccEmails] NVARCHAR(500) NULL,
        [contactName] NVARCHAR(100) NULL,
        [isActive] BIT NOT NULL CONSTRAINT [BankMailContact_isActive_df] DEFAULT 1,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [BankMailContact_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        [updatedAt] DATETIME2 NOT NULL,
        CONSTRAINT [BankMailContact_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [BankMailContact_companyId_bankName_key] UNIQUE NONCLUSTERED ([companyId], [bankName])
    );

IF OBJECT_ID('dbo.BankMailTemplate', 'U') IS NULL
    CREATE TABLE [dbo].[BankMailTemplate] (
        [id] INT IDENTITY(1,1) NOT NULL,
        [companyId] INT NOT NULL,
        [subject] NVARCHAR(300) NOT NULL,
        [body] NVARCHAR(MAX) NOT NULL,
        [updatedByUserId] INT NULL,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [BankMailTemplate_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        [updatedAt] DATETIME2 NOT NULL,
        CONSTRAINT [BankMailTemplate_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [BankMailTemplate_companyId_key] UNIQUE NONCLUSTERED ([companyId])
    );

IF OBJECT_ID('dbo.BankMailDispatch', 'U') IS NULL
    CREATE TABLE [dbo].[BankMailDispatch] (
        [id] INT IDENTITY(1,1) NOT NULL,
        [companyId] INT NOT NULL,
        [payrollRunId] INT NOT NULL,
        [bankName] NVARCHAR(100) NOT NULL,
        [toEmails] NVARCHAR(500) NOT NULL,
        [ccEmails] NVARCHAR(500) NULL,
        [subject] NVARCHAR(300) NOT NULL,
        [body] NVARCHAR(MAX) NOT NULL,
        [attachments] NVARCHAR(500) NULL,
        [status] NVARCHAR(20) NOT NULL,
        [error] NVARCHAR(500) NULL,
        [sentByUserId] INT NULL,
        [sentAt] DATETIME2 NOT NULL CONSTRAINT [BankMailDispatch_sentAt_df] DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT [BankMailDispatch_pkey] PRIMARY KEY CLUSTERED ([id])
    );

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'BankMailDispatch_companyId_payrollRunId_idx')
    CREATE NONCLUSTERED INDEX [BankMailDispatch_companyId_payrollRunId_idx] ON [dbo].[BankMailDispatch]([companyId], [payrollRunId]);
