-- 20261013150000_visitor_type_purposes
--
-- Purposes of visit per visitor type (admin-maintained at Visitor → Directory).
-- Additive: a new table; nothing existing is changed.

CREATE TABLE [dbo].[VisitorTypePurpose] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [visitorType] NVARCHAR(100) NOT NULL,
    [label] NVARCHAR(150) NOT NULL,
    [value] NVARCHAR(100) NOT NULL,
    [isActive] BIT NOT NULL CONSTRAINT [VisitorTypePurpose_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdBy] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [VisitorTypePurpose_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [VisitorTypePurpose_pkey] PRIMARY KEY CLUSTERED ([id])
);

CREATE UNIQUE NONCLUSTERED INDEX [VisitorTypePurpose_companyId_visitorType_value_key]
    ON [dbo].[VisitorTypePurpose]([companyId], [visitorType], [value]);

CREATE NONCLUSTERED INDEX [VisitorTypePurpose_companyId_visitorType_isActive_idx]
    ON [dbo].[VisitorTypePurpose]([companyId], [visitorType], [isActive]);
