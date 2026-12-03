-- 20261203120000_employee_asset_details
--
-- Employee > Assets tab gets the device details the old ERP's Assets tab
-- had (HRMS_ASSETS_EMPLOYEE: MAKE, OS, IP_ADDRESS) plus RAM and ROM, for
-- laptops / mobiles issued to an employee. All free text and nullable, so
-- existing allocations are unchanged. Additive and safe to run again.
--
-- Apply with: node scripts/apply-migration.mjs 20261203120000_employee_asset_details --apply

IF COL_LENGTH('dbo.EmployeeAssetAllocation', 'make') IS NULL
    ALTER TABLE [dbo].[EmployeeAssetAllocation] ADD [make] NVARCHAR(50) NULL;

IF COL_LENGTH('dbo.EmployeeAssetAllocation', 'ram') IS NULL
    ALTER TABLE [dbo].[EmployeeAssetAllocation] ADD [ram] NVARCHAR(30) NULL;

IF COL_LENGTH('dbo.EmployeeAssetAllocation', 'rom') IS NULL
    ALTER TABLE [dbo].[EmployeeAssetAllocation] ADD [rom] NVARCHAR(30) NULL;

IF COL_LENGTH('dbo.EmployeeAssetAllocation', 'os') IS NULL
    ALTER TABLE [dbo].[EmployeeAssetAllocation] ADD [os] NVARCHAR(50) NULL;

IF COL_LENGTH('dbo.EmployeeAssetAllocation', 'ipAddress') IS NULL
    ALTER TABLE [dbo].[EmployeeAssetAllocation] ADD [ipAddress] NVARCHAR(45) NULL;
