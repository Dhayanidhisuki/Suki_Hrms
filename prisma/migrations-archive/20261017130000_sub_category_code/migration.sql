-- 20261017130000_sub_category_code
--
-- SubCategory gets its own master code (SUB001…) and an optional description
-- so Masters > Categories > Sub Categories works like every other simple
-- master (code column, CSV, search). Any rows already present are back-filled
-- from their id before the column is made NOT NULL. Additive and idempotent.
--
-- `prisma migrate deploy` sends this whole file to SQL Server as ONE batch,
-- and SQL Server compiles a batch before running any of it: a statement that
-- names a column added earlier in the same batch fails to compile ("Invalid
-- column name 'code'") and the whole migration fails. That is what happened
-- on hrmsdemo (P3009). Every statement that uses the new column therefore runs
-- through EXEC, which is compiled only when it is reached. The same file still
-- works with scripts/apply-migration.mjs (one statement at a time).
--
-- Apply with: npx prisma migrate deploy
--         or: node scripts/apply-migration.mjs 20261017130000_sub_category_code --apply

IF COL_LENGTH('dbo.SubCategory', 'code') IS NULL
    ALTER TABLE [dbo].[SubCategory] ADD [code] NVARCHAR(20) NULL;

IF COL_LENGTH('dbo.SubCategory', 'code') IS NOT NULL
    EXEC('UPDATE [dbo].[SubCategory] SET [code] = ''SUB'' + RIGHT(''000'' + CAST([id] AS VARCHAR(10)), 3) WHERE [code] IS NULL');

-- Only while still nullable: altering a column that the unique index below
-- already covers is refused, so a re-run must skip this.
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('dbo.SubCategory') AND name = 'code' AND is_nullable = 1)
    EXEC('ALTER TABLE [dbo].[SubCategory] ALTER COLUMN [code] NVARCHAR(20) NOT NULL');

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'SubCategory_code_key' AND object_id = OBJECT_ID('dbo.SubCategory'))
    EXEC('CREATE UNIQUE NONCLUSTERED INDEX [SubCategory_code_key] ON [dbo].[SubCategory]([code])');

IF COL_LENGTH('dbo.SubCategory', 'description') IS NULL
    ALTER TABLE [dbo].[SubCategory] ADD [description] NVARCHAR(500) NULL;
