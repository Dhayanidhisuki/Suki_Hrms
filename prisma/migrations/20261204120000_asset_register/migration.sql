-- 20261204120000_asset_register
--
-- ESS Asset Desk → Asset Register: every unit IT holds (in stock, with an
-- employee, under repair, retired) with its asset tag, serial, specs, branch
-- (Unit: Chennai / Hosur) and purchase details, for stock counts and the
-- branch-wise headcount mapping. New empty table, plus one nullable column on
-- EmployeeAssetAllocation linking an allocation to the unit handed over.
-- Existing rows are unchanged. Safe to run again. (One statement per IF:
-- apply-migration.mjs splits on ';'.)
--
-- Apply with: node scripts/apply-migration.mjs 20261204120000_asset_register --apply

IF OBJECT_ID(N'dbo.AssetItem', N'U') IS NULL CREATE TABLE [dbo].[AssetItem] ([id] INT NOT NULL IDENTITY(1,1), [companyId] INT NOT NULL, [assetMasterId] INT NOT NULL, [assetTag] NVARCHAR(30) NOT NULL, [serialNumber] NVARCHAR(50), [make] NVARCHAR(50), [model] NVARCHAR(100), [ram] NVARCHAR(30), [rom] NVARCHAR(30), [os] NVARCHAR(50), [unitId] INT, [status] NVARCHAR(20) NOT NULL CONSTRAINT [AssetItem_status_df] DEFAULT 'IN_STOCK', [purchaseDate] DATETIME2, [purchaseValue] DECIMAL(12,2), [vendor] NVARCHAR(100), [invoiceNo] NVARCHAR(50), [warrantyUntil] DATETIME2, [notes] NVARCHAR(500), [createdByUserId] INT, [createdAt] DATETIME2 NOT NULL CONSTRAINT [AssetItem_createdAt_df] DEFAULT CURRENT_TIMESTAMP, [updatedAt] DATETIME2 NOT NULL, CONSTRAINT [AssetItem_pkey] PRIMARY KEY CLUSTERED ([id]), CONSTRAINT [AssetItem_companyId_assetTag_key] UNIQUE NONCLUSTERED ([companyId],[assetTag]));
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'AssetItem_companyId_idx') CREATE NONCLUSTERED INDEX [AssetItem_companyId_idx] ON [dbo].[AssetItem]([companyId]);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'AssetItem_assetMasterId_idx') CREATE NONCLUSTERED INDEX [AssetItem_assetMasterId_idx] ON [dbo].[AssetItem]([assetMasterId]);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'AssetItem_unitId_idx') CREATE NONCLUSTERED INDEX [AssetItem_unitId_idx] ON [dbo].[AssetItem]([unitId]);
IF COL_LENGTH('dbo.EmployeeAssetAllocation', 'assetItemId') IS NULL ALTER TABLE [dbo].[EmployeeAssetAllocation] ADD [assetItemId] INT NULL;
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'EmployeeAssetAllocation_assetItemId_idx') EXEC(N'CREATE NONCLUSTERED INDEX [EmployeeAssetAllocation_assetItemId_idx] ON [dbo].[EmployeeAssetAllocation]([assetItemId])');
