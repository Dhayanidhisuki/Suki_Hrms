-- 20261203140000_employee_asset_photos
--
-- Employee > Assets tab: optional photos per allocated asset — its condition
-- when new, or a crack / damage found later. One row per photo; the file
-- itself lives under uploads/employees/<employeeId>/assets/<allocationId>/.
-- Deleting the allocation deletes its photo rows (ON DELETE CASCADE).
-- Additive only: a new table, its index and its foreign key. Every statement
-- checks first, so running it twice is harmless.
--
-- Apply with: node scripts/apply-migration.mjs 20261203140000_employee_asset_photos --apply

SET XACT_ABORT ON;
BEGIN TRAN;

IF OBJECT_ID(N'dbo.EmployeeAssetPhoto', N'U') IS NULL CREATE TABLE [dbo].[EmployeeAssetPhoto] ([id] INT NOT NULL IDENTITY(1,1), [allocationId] INT NOT NULL, [storageKey] NVARCHAR(400) NOT NULL, [originalFileName] NVARCHAR(260) NOT NULL, [fileSizeBytes] INT NOT NULL, [note] NVARCHAR(200) NULL, [uploadedByUserId] INT NULL, [createdAt] DATETIME2 NOT NULL CONSTRAINT [EmployeeAssetPhoto_createdAt_df] DEFAULT CURRENT_TIMESTAMP, CONSTRAINT [EmployeeAssetPhoto_pkey] PRIMARY KEY CLUSTERED ([id]));
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'EmployeeAssetPhoto_allocationId_idx' AND object_id = OBJECT_ID(N'dbo.EmployeeAssetPhoto')) CREATE NONCLUSTERED INDEX [EmployeeAssetPhoto_allocationId_idx] ON [dbo].[EmployeeAssetPhoto]([allocationId]);
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'EmployeeAssetPhoto_allocationId_fkey') ALTER TABLE [dbo].[EmployeeAssetPhoto] ADD CONSTRAINT [EmployeeAssetPhoto_allocationId_fkey] FOREIGN KEY ([allocationId]) REFERENCES [dbo].[EmployeeAssetAllocation]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT TRAN;
