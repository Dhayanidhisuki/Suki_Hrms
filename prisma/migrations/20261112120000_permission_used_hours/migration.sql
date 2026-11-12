-- 20261112120000_permission_used_hours
--
-- PermissionRequest.usedHours / usageSettledAt: the hours of an approved
-- permission actually needed, worked out from the day's punches; the unused
-- part goes back to the monthly allowance (src/lib/permissionUsage.ts).
-- NULL = not settled yet, the applied hours count in full.
--
-- Additive and idempotent: two nullable columns, nothing else touched.
-- Apply with: node scripts/apply-migration.mjs 20261112120000_permission_used_hours --apply

IF COL_LENGTH('dbo.PermissionRequest', 'usedHours') IS NULL
    ALTER TABLE [dbo].[PermissionRequest] ADD [usedHours] DECIMAL(4,2) NULL;

IF COL_LENGTH('dbo.PermissionRequest', 'usageSettledAt') IS NULL
    ALTER TABLE [dbo].[PermissionRequest] ADD [usageSettledAt] DATETIME2 NULL;
