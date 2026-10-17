-- 20261017140000_sub_category_unlink
--
-- Sub Category is an independent master, not a child of Category: the
-- employee form's Subcategory dropdown lists every sub-category regardless
-- of the category chosen. Drops the parent link added by 20261017120000.
-- Idempotent.
--
-- Apply with: node scripts/apply-migration.mjs 20261017140000_sub_category_unlink --apply
-- (each statement runs on its own; no BEGIN TRY / GO blocks here).

IF EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'SubCategory_categoryId_fkey')
    ALTER TABLE [dbo].[SubCategory] DROP CONSTRAINT [SubCategory_categoryId_fkey];

IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'SubCategory_categoryId_idx' AND object_id = OBJECT_ID('dbo.SubCategory'))
    DROP INDEX [SubCategory_categoryId_idx] ON [dbo].[SubCategory];

IF COL_LENGTH('dbo.SubCategory', 'categoryId') IS NOT NULL
    ALTER TABLE [dbo].[SubCategory] DROP COLUMN [categoryId];
