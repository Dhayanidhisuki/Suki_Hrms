-- 20261203180000_asset_managers
--
-- Masters > Asset Masters → Asset managers: one list of employees, for every
-- asset type, who get the ESS Asset Desk (allocate, edit, return and photograph
-- assets, and keep the asset types). New empty table; nothing else changes.
-- Safe to run again. (One statement per IF: apply-migration.mjs splits on ';'.)
--
-- Apply with: node scripts/apply-migration.mjs 20261203180000_asset_managers --apply

IF OBJECT_ID(N'dbo.AssetManager', N'U') IS NULL CREATE TABLE [dbo].[AssetManager] ([id] INT NOT NULL IDENTITY(1,1), [employeeId] INT NOT NULL, [createdAt] DATETIME2 NOT NULL CONSTRAINT [AssetManager_createdAt_df] DEFAULT CURRENT_TIMESTAMP, CONSTRAINT [AssetManager_pkey] PRIMARY KEY CLUSTERED ([id]), CONSTRAINT [AssetManager_employeeId_key] UNIQUE NONCLUSTERED ([employeeId]));
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'AssetManager_employeeId_fkey') ALTER TABLE [dbo].[AssetManager] ADD CONSTRAINT [AssetManager_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;
