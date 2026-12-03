-- 20261203160000_asset_master_details
--
-- Masters > Asset Masters: an asset type now carries its device type and
-- standard details (make, model, RAM, ROM, OS, default value). Allocating
-- the type on an employee's Assets tab fills the same fields there, where
-- each unit can still differ. All nullable, so existing asset types are
-- unchanged. Additive and safe to run again.
--
-- Apply with: node scripts/apply-migration.mjs 20261203160000_asset_master_details --apply

IF COL_LENGTH('dbo.AssetMaster', 'deviceType') IS NULL
    ALTER TABLE [dbo].[AssetMaster] ADD [deviceType] NVARCHAR(50) NULL;

IF COL_LENGTH('dbo.AssetMaster', 'make') IS NULL
    ALTER TABLE [dbo].[AssetMaster] ADD [make] NVARCHAR(50) NULL;

IF COL_LENGTH('dbo.AssetMaster', 'model') IS NULL
    ALTER TABLE [dbo].[AssetMaster] ADD [model] NVARCHAR(100) NULL;

IF COL_LENGTH('dbo.AssetMaster', 'ram') IS NULL
    ALTER TABLE [dbo].[AssetMaster] ADD [ram] NVARCHAR(30) NULL;

IF COL_LENGTH('dbo.AssetMaster', 'rom') IS NULL
    ALTER TABLE [dbo].[AssetMaster] ADD [rom] NVARCHAR(30) NULL;

IF COL_LENGTH('dbo.AssetMaster', 'os') IS NULL
    ALTER TABLE [dbo].[AssetMaster] ADD [os] NVARCHAR(50) NULL;

IF COL_LENGTH('dbo.AssetMaster', 'defaultValue') IS NULL
    ALTER TABLE [dbo].[AssetMaster] ADD [defaultValue] DECIMAL(12,2) NULL;
