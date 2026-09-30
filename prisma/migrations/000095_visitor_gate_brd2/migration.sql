-- Visitor & Gate BRD tier-2: photo/return fields, company config,
-- GNR routing, cross-company access log.

ALTER TABLE [dbo].[VisitorGatePass]
ADD [photoUrl] NVARCHAR(500) NULL,
    [returnReason] NVARCHAR(500) NULL;

CREATE TABLE [dbo].[VisitorGateConfig] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [defaultQrValidMinutes] INT NOT NULL CONSTRAINT [VisitorGateConfig_qrMin_df] DEFAULT 1440,
    [defaultQrMaxScans] INT NOT NULL CONSTRAINT [VisitorGateConfig_maxScans_df] DEFAULT 10,
    [allowEmergencyWalkIn] BIT NOT NULL CONSTRAINT [VisitorGateConfig_walkIn_df] DEFAULT 0,
    [photoRequiredOnCheckIn] BIT NOT NULL CONSTRAINT [VisitorGateConfig_photo_df] DEFAULT 0,
    [overdueEscalationEmpId] INT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [VisitorGateConfig_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [VisitorGateConfig_pkey] PRIMARY KEY ([id]),
    CONSTRAINT [VisitorGateConfig_companyId_key] UNIQUE ([companyId])
);

CREATE TABLE [dbo].[GNRNotificationRule] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [movementType] NVARCHAR(50) NOT NULL,
    [notifyEmpId] INT NOT NULL,
    [isActive] BIT NOT NULL CONSTRAINT [GNRNotificationRule_active_df] DEFAULT 1,
    [deletedAt] DATETIME2 NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [GNRNotificationRule_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [GNRNotificationRule_pkey] PRIMARY KEY ([id])
);
CREATE INDEX [GNRNotificationRule_companyId_movementType_idx] ON [dbo].[GNRNotificationRule]([companyId],[movementType]);

CREATE TABLE [dbo].[CrossCompanyAccessLog] (
    [id] INT NOT NULL IDENTITY(1,1),
    [targetCompanyId] INT NOT NULL,
    [userId] INT NULL,
    [path] NVARCHAR(300) NOT NULL,
    [method] NVARCHAR(10) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [CrossCompanyAccessLog_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [CrossCompanyAccessLog_pkey] PRIMARY KEY ([id])
);
CREATE INDEX [CrossCompanyAccessLog_targetCompanyId_createdAt_idx] ON [dbo].[CrossCompanyAccessLog]([targetCompanyId],[createdAt]);
