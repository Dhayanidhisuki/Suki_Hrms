-- Performance: company-defined KPI library role packs (editable alongside the
-- built-in Manufacturing / IT packs). The pack's KRAs and KPIs are stored as
-- JSON (same shape as src/lib/performance/industryLibrary.ts RolePack.kras).
-- Additive only. Apply with: node scripts/apply-migration.mjs 20261116200000_kpi_library_packs [--apply]

SET XACT_ABORT ON;
BEGIN TRAN;

IF OBJECT_ID(N'dbo.KpiLibraryPack', N'U') IS NULL CREATE TABLE [dbo].[KpiLibraryPack] ([id] INT NOT NULL IDENTITY(1,1), [companyId] INT NOT NULL, [industry] NVARCHAR(20) NOT NULL, [role] NVARCHAR(150) NOT NULL, [description] NVARCHAR(1000) NULL, [templateCode] NVARCHAR(30) NOT NULL, [definitionJson] NVARCHAR(max) NOT NULL, [createdByUserId] INT NULL, [deletedAt] DATETIME2 NULL, [createdAt] DATETIME2 NOT NULL CONSTRAINT [KpiLibraryPack_createdAt_df] DEFAULT CURRENT_TIMESTAMP, [updatedAt] DATETIME2 NOT NULL, CONSTRAINT [KpiLibraryPack_pkey] PRIMARY KEY CLUSTERED ([id]));
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'KpiLibraryPack_companyId_idx' AND object_id = OBJECT_ID(N'dbo.KpiLibraryPack')) CREATE NONCLUSTERED INDEX [KpiLibraryPack_companyId_idx] ON [dbo].[KpiLibraryPack]([companyId]);

COMMIT TRAN;
