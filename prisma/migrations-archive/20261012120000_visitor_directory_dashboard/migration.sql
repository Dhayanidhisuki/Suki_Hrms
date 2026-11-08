-- 20261012120000_visitor_directory_dashboard
--
-- Visitor dashboard support: finance-team email targets on
-- VisitorGateConfig, plus the admin-maintained name list per visitor type
-- (Supplier/Customer/...) that feeds the pass form's party dropdown and
-- the dashboard's per-party counts.

ALTER TABLE [dbo].[VisitorGateConfig] ADD
    [financeEmails] NVARCHAR(500);

CREATE TABLE [dbo].[VisitorDirectoryEntry] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [visitorType] NVARCHAR(100) NOT NULL,
    [name] NVARCHAR(200) NOT NULL,
    [contact] NVARCHAR(200),
    [isActive] BIT NOT NULL CONSTRAINT [VisitorDirectoryEntry_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdBy] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [VisitorDirectoryEntry_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [VisitorDirectoryEntry_pkey] PRIMARY KEY CLUSTERED ([id])
);

CREATE UNIQUE NONCLUSTERED INDEX [VisitorDirectoryEntry_companyId_visitorType_name_key]
    ON [dbo].[VisitorDirectoryEntry]([companyId], [visitorType], [name]);

CREATE NONCLUSTERED INDEX [VisitorDirectoryEntry_companyId_visitorType_isActive_idx]
    ON [dbo].[VisitorDirectoryEntry]([companyId], [visitorType], [isActive]);
