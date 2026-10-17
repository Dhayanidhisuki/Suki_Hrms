-- 20261017120000_sub_category
--
-- Sub-categories maintained under a Category on Masters > Categories, so the
-- employee form's Subcategory becomes a dropdown instead of free text. The
-- employee's JobInfo keeps storing the chosen sub-category by name
-- (JobInfo.subCategory is unchanged), so nothing existing changes.
-- Additive and idempotent.
--
-- Apply with: node scripts/apply-migration.mjs 20261017120000_sub_category --apply
-- (each statement runs on its own; no BEGIN TRY / GO blocks here).

IF OBJECT_ID('dbo.SubCategory', 'U') IS NULL
CREATE TABLE [dbo].[SubCategory] (
    [id] INT IDENTITY(1,1) NOT NULL,
    [categoryId] INT NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [isActive] BIT NOT NULL CONSTRAINT [SubCategory_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2 NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [SubCategory_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [SubCategory_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [SubCategory_pkey] PRIMARY KEY CLUSTERED ([id])
);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'SubCategory_categoryId_idx' AND object_id = OBJECT_ID('dbo.SubCategory'))
CREATE NONCLUSTERED INDEX [SubCategory_categoryId_idx] ON [dbo].[SubCategory]([categoryId]);

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'SubCategory_categoryId_fkey')
ALTER TABLE [dbo].[SubCategory] ADD CONSTRAINT [SubCategory_categoryId_fkey] FOREIGN KEY ([categoryId]) REFERENCES [dbo].[Category]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
