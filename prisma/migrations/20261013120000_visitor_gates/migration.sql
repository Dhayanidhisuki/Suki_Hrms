-- 20261013120000_visitor_gates
--
-- Per-gate visitor control: an admin-maintained list of gates, the gate a
-- pass is valid at, and the gate a Security login works at. Additive and
-- nullable — existing passes/logins keep working (null = no gate restriction).

CREATE TABLE [dbo].[VisitorGate] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [isActive] BIT NOT NULL CONSTRAINT [VisitorGate_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdBy] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [VisitorGate_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [VisitorGate_pkey] PRIMARY KEY CLUSTERED ([id])
);

CREATE UNIQUE NONCLUSTERED INDEX [VisitorGate_companyId_name_key]
    ON [dbo].[VisitorGate]([companyId], [name]);

CREATE NONCLUSTERED INDEX [VisitorGate_companyId_isActive_idx]
    ON [dbo].[VisitorGate]([companyId], [isActive]);

ALTER TABLE [dbo].[VisitorGatePass] ADD [gateId] INT NULL;

CREATE NONCLUSTERED INDEX [VisitorGatePass_companyId_gateId_idx]
    ON [dbo].[VisitorGatePass]([companyId], [gateId]);

ALTER TABLE [dbo].[User] ADD [gateId] INT NULL;
