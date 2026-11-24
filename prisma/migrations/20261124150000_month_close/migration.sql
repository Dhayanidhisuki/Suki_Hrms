-- 20261124150000_month_close
--
-- Month Close (Masters > Payroll Settings > Month Close): the desks a company's
-- salary month moves through, where each part of a month is now, and its
-- history. Four new tables, nothing else is touched. A company with no desks
-- works exactly as before.
--
-- Additive and idempotent.
-- Apply with: node scripts/apply-migration.mjs 20261124150000_month_close --apply

IF OBJECT_ID('dbo.MonthCloseConfig', 'U') IS NULL
    CREATE TABLE [dbo].[MonthCloseConfig] (
        [id] INT NOT NULL IDENTITY(1,1),
        [companyId] INT NOT NULL,
        [handOver] NVARCHAR(10) NOT NULL CONSTRAINT [MonthCloseConfig_handOver_df] DEFAULT 'COMPANY',
        [returnNeedsReason] BIT NOT NULL CONSTRAINT [MonthCloseConfig_returnNeedsReason_df] DEFAULT 1,
        [allowSamePerson] BIT NOT NULL CONSTRAINT [MonthCloseConfig_allowSamePerson_df] DEFAULT 1,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [MonthCloseConfig_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        [updatedAt] DATETIME2 NOT NULL,
        CONSTRAINT [MonthCloseConfig_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [MonthCloseConfig_companyId_key] UNIQUE ([companyId])
    );

IF OBJECT_ID('dbo.MonthCloseDesk', 'U') IS NULL
    CREATE TABLE [dbo].[MonthCloseDesk] (
        [id] INT NOT NULL IDENTITY(1,1),
        [companyId] INT NOT NULL,
        [stageOrder] INT NOT NULL,
        [name] NVARCHAR(60) NOT NULL,
        [kind] NVARCHAR(10) NOT NULL,
        [buttonLabel] NVARCHAR(40) NOT NULL,
        [roleId] INT NULL,
        [userId] INT NULL,
        [dueDay] INT NULL,
        [isActive] BIT NOT NULL CONSTRAINT [MonthCloseDesk_isActive_df] DEFAULT 1,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [MonthCloseDesk_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        [updatedAt] DATETIME2 NOT NULL,
        CONSTRAINT [MonthCloseDesk_pkey] PRIMARY KEY CLUSTERED ([id])
    );

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'MonthCloseDesk_companyId_stageOrder_idx' AND object_id = OBJECT_ID('dbo.MonthCloseDesk'))
    EXEC(N'CREATE NONCLUSTERED INDEX [MonthCloseDesk_companyId_stageOrder_idx] ON [dbo].[MonthCloseDesk]([companyId], [stageOrder])');

IF OBJECT_ID('dbo.MonthClosePart', 'U') IS NULL
    CREATE TABLE [dbo].[MonthClosePart] (
        [id] INT NOT NULL IDENTITY(1,1),
        [companyId] INT NOT NULL,
        [year] INT NOT NULL,
        [month] INT NOT NULL,
        [unitKey] INT NOT NULL,
        [deskId] INT NULL,
        [stageOrder] INT NOT NULL,
        [closed] BIT NOT NULL CONSTRAINT [MonthClosePart_closed_df] DEFAULT 0,
        [version] INT NOT NULL CONSTRAINT [MonthClosePart_version_df] DEFAULT 0,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [MonthClosePart_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        [updatedAt] DATETIME2 NOT NULL,
        CONSTRAINT [MonthClosePart_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [MonthClosePart_companyId_year_month_unitKey_key] UNIQUE ([companyId], [year], [month], [unitKey])
    );

IF OBJECT_ID('dbo.MonthCloseEvent', 'U') IS NULL
    CREATE TABLE [dbo].[MonthCloseEvent] (
        [id] INT NOT NULL IDENTITY(1,1),
        [companyId] INT NOT NULL,
        [year] INT NOT NULL,
        [month] INT NOT NULL,
        [unitKey] INT NOT NULL,
        [action] NVARCHAR(10) NOT NULL,
        [fromDesk] NVARCHAR(60) NOT NULL,
        [toDesk] NVARCHAR(60) NULL,
        [fromDeskId] INT NULL,
        [note] NVARCHAR(1000) NULL,
        [userId] INT NULL,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [MonthCloseEvent_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT [MonthCloseEvent_pkey] PRIMARY KEY CLUSTERED ([id])
    );

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'MonthCloseEvent_companyId_year_month_idx' AND object_id = OBJECT_ID('dbo.MonthCloseEvent'))
    EXEC(N'CREATE NONCLUSTERED INDEX [MonthCloseEvent_companyId_year_month_idx] ON [dbo].[MonthCloseEvent]([companyId], [year], [month])');
