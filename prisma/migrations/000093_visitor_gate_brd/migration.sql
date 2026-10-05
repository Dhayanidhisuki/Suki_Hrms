-- Visitor & Gate Management BRD gaps: walk-in/scan fields on the pass,
-- gate locations, watchlist, scan log, audit trail, approval rules.

ALTER TABLE [dbo].[VisitorGatePass]
ADD [isWalkIn] BIT NOT NULL CONSTRAINT [VisitorGatePass_isWalkIn_df] DEFAULT 0,
    [walkInReason] NVARCHAR(500) NULL,
    [qrScanCount] INT NOT NULL CONSTRAINT [VisitorGatePass_qrScanCount_df] DEFAULT 0,
    [qrMaxScans] INT NOT NULL CONSTRAINT [VisitorGatePass_qrMaxScans_df] DEFAULT 10,
    [pendingApproverEmpId] INT NULL,
    [overdueNotifiedAt] DATETIME2 NULL;

CREATE TABLE [dbo].[GateLocation] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [code] NVARCHAR(20) NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [isActive] BIT NOT NULL CONSTRAINT [GateLocation_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2 NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [GateLocation_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [GateLocation_pkey] PRIMARY KEY ([id]),
    CONSTRAINT [GateLocation_companyId_code_key] UNIQUE ([companyId],[code])
);
CREATE INDEX [GateLocation_companyId_idx] ON [dbo].[GateLocation]([companyId]);

CREATE TABLE [dbo].[VisitorWatchlist] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [visitorName] NVARCHAR(100) NULL,
    [mobileNo] NVARCHAR(15) NULL,
    [identityProofNumber] NVARCHAR(100) NULL,
    [reason] NVARCHAR(500) NOT NULL,
    [isActive] BIT NOT NULL CONSTRAINT [VisitorWatchlist_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2 NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [VisitorWatchlist_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [VisitorWatchlist_pkey] PRIMARY KEY ([id])
);
CREATE INDEX [VisitorWatchlist_companyId_isActive_idx] ON [dbo].[VisitorWatchlist]([companyId],[isActive]);

CREATE TABLE [dbo].[VisitorScanLog] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [visitorGatePassId] INT NULL,
    [token] NVARCHAR(64) NULL,
    [result] NVARCHAR(20) NOT NULL,
    [reason] NVARCHAR(300) NULL,
    [gateLocation] NVARCHAR(50) NULL,
    [scannedBy] INT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [VisitorScanLog_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [VisitorScanLog_pkey] PRIMARY KEY ([id])
);
CREATE INDEX [VisitorScanLog_companyId_result_idx] ON [dbo].[VisitorScanLog]([companyId],[result]);
CREATE INDEX [VisitorScanLog_companyId_createdAt_idx] ON [dbo].[VisitorScanLog]([companyId],[createdAt]);

CREATE TABLE [dbo].[VisitorAuditLog] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [entity] NVARCHAR(20) NOT NULL,
    [entityId] INT NOT NULL,
    [action] NVARCHAR(50) NOT NULL,
    [actorUserId] INT NULL,
    [detail] NVARCHAR(500) NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [VisitorAuditLog_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [VisitorAuditLog_pkey] PRIMARY KEY ([id])
);
CREATE INDEX [VisitorAuditLog_companyId_entity_entityId_idx] ON [dbo].[VisitorAuditLog]([companyId],[entity],[entityId]);
CREATE INDEX [VisitorAuditLog_companyId_createdAt_idx] ON [dbo].[VisitorAuditLog]([companyId],[createdAt]);

CREATE TABLE [dbo].[VisitorApprovalRule] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [visitorTypeValue] NVARCHAR(100) NULL,
    [departmentId] INT NULL,
    [hostEmployeeId] INT NULL,
    [approverEmpId] INT NOT NULL,
    [isActive] BIT NOT NULL CONSTRAINT [VisitorApprovalRule_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2 NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [VisitorApprovalRule_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [VisitorApprovalRule_pkey] PRIMARY KEY ([id])
);
CREATE INDEX [VisitorApprovalRule_companyId_isActive_idx] ON [dbo].[VisitorApprovalRule]([companyId],[isActive]);
