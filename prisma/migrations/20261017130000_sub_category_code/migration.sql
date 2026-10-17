-- 20261017130000_sub_category_code
--
-- SubCategory gets its own master code (SUB001…) and an optional description
-- so Masters > Categories > Sub Categories works like every other simple
-- master (code column, CSV, search). Any rows already present are back-filled
-- from their id before the column is made NOT NULL. Additive and idempotent.
--
-- Apply with: node scripts/apply-migration.mjs 20261017130000_sub_category_code --apply
-- (each statement runs on its own; no BEGIN TRY / GO blocks here).

IF COL_LENGTH('dbo.SubCategory', 'code') IS NULL
    ALTER TABLE [dbo].[SubCategory] ADD [code] NVARCHAR(20) NULL;

UPDATE [dbo].[SubCategory] SET [code] = 'SUB' + RIGHT('000' + CAST([id] AS VARCHAR(10)), 3) WHERE [code] IS NULL;

ALTER TABLE [dbo].[SubCategory] ALTER COLUMN [code] NVARCHAR(20) NOT NULL;

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'SubCategory_code_key' AND object_id = OBJECT_ID('dbo.SubCategory'))
    CREATE UNIQUE NONCLUSTERED INDEX [SubCategory_code_key] ON [dbo].[SubCategory]([code]);

IF COL_LENGTH('dbo.SubCategory', 'description') IS NULL
    ALTER TABLE [dbo].[SubCategory] ADD [description] NVARCHAR(500) NULL;
