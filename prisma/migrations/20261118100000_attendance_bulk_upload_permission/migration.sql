-- Attendance bulk upload permission (2026-11-18).
--
-- Daily / Monthly Attendance gained an Excel bulk upload
-- (POST /api/workforce/attendance/bulk, mode 'upload'). It is its own
-- permission so Admin > Roles can take it away from a role that may still
-- correct single days. Every role that can already edit attendance gets it,
-- so nothing changes for anyone until an admin removes it.
-- Idempotent: safe to run more than once.

IF NOT EXISTS (SELECT 1 FROM [dbo].[Permission] WHERE [code] = 'workforce.attendance.bulkupload')
    INSERT INTO [dbo].[Permission] ([code], [module], [submodule], [page], [action], [description], [isActive], [createdAt], [updatedAt])
    VALUES ('workforce.attendance.bulkupload', 'workforce', 'attendance', NULL, 'bulkupload',
            'Bulk upload attendance from Excel (Daily / Monthly Attendance)', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO [dbo].[RolePermission] ([roleId], [permissionId], [createdAt])
SELECT rp.[roleId], bulk.[id], CURRENT_TIMESTAMP
FROM [dbo].[RolePermission] rp
JOIN [dbo].[Permission] edit ON edit.[id] = rp.[permissionId] AND edit.[code] = 'workforce.attendance.edit'
CROSS JOIN (SELECT [id] FROM [dbo].[Permission] WHERE [code] = 'workforce.attendance.bulkupload') bulk
WHERE NOT EXISTS (
    SELECT 1 FROM [dbo].[RolePermission] x WHERE x.[roleId] = rp.[roleId] AND x.[permissionId] = bulk.[id]
);
