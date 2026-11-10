-- 20261110150000_face_update_unlock
--
-- Face photos: the employee sets them up once; replacing them needs HR.
--   * Employee.faceUpdateAllowedUntil / faceUpdateAllowedById: HR/admin
--     allowed one update, open until this time and closed again as soon as
--     the new photos are saved.
--   * Employee.faceUpdateRequestedAt / faceUpdateRequestNote: the
--     employee asked for an update, and why.
--   * FaceEnrollment.hrCheckedAt / hrCheckedById: an employee's own set is
--     in use at once; HR confirms afterwards that it shows the right person.
--
-- Additive and idempotent. Requires 20261110120000_face_enrollment.
-- Apply with: node scripts/apply-migration.mjs 20261110150000_face_update_unlock --apply

IF COL_LENGTH('dbo.Employee', 'faceUpdateAllowedUntil') IS NULL
    ALTER TABLE [dbo].[Employee] ADD [faceUpdateAllowedUntil] DATETIME2 NULL;

IF COL_LENGTH('dbo.Employee', 'faceUpdateAllowedById') IS NULL
    ALTER TABLE [dbo].[Employee] ADD [faceUpdateAllowedById] INT NULL;

IF COL_LENGTH('dbo.Employee', 'faceUpdateRequestedAt') IS NULL
    ALTER TABLE [dbo].[Employee] ADD [faceUpdateRequestedAt] DATETIME2 NULL;

IF COL_LENGTH('dbo.Employee', 'faceUpdateRequestNote') IS NULL
    ALTER TABLE [dbo].[Employee] ADD [faceUpdateRequestNote] NVARCHAR(300) NULL;

IF COL_LENGTH('dbo.FaceEnrollment', 'hrCheckedAt') IS NULL
    ALTER TABLE [dbo].[FaceEnrollment] ADD [hrCheckedAt] DATETIME2 NULL;

IF COL_LENGTH('dbo.FaceEnrollment', 'hrCheckedById') IS NULL
    ALTER TABLE [dbo].[FaceEnrollment] ADD [hrCheckedById] INT NULL;
