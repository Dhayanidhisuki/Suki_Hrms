-- Superadmin per-company module access control.
-- Purely additive: one new table. No row for a (companyId, moduleKey) pair
-- means the module is ENABLED (default-on) — applying this cannot change
-- what any existing company user sees until a superadmin saves a toggle.

CREATE TABLE [dbo].[CompanyModule] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [moduleKey] NVARCHAR(50) NOT NULL,
    [enabled] BIT NOT NULL CONSTRAINT [CompanyModule_enabled_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [CompanyModule_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [CompanyModule_pkey] PRIMARY KEY CLUSTERED ([id])
);

ALTER TABLE [dbo].[CompanyModule]
    ADD CONSTRAINT [CompanyModule_companyId_fkey]
    FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]);

CREATE UNIQUE NONCLUSTERED INDEX [CompanyModule_companyId_moduleKey_key]
    ON [dbo].[CompanyModule]([companyId], [moduleKey]);
