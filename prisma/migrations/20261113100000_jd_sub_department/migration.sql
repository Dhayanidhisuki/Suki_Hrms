-- JD Master: a job description can name a sub-department (e.g. Software Engineering → React Development).
-- Additive and nullable; every statement checks first, so running it twice is harmless.
-- Apply with: node scripts/apply-migration.mjs 20261113100000_jd_sub_department [--apply]
-- Applied 2026-11-13 on suki_hrms, hrmsdemo, kun_hrms, acehrms and neohrms.

SET XACT_ABORT ON;
BEGIN TRAN;

IF COL_LENGTH(N'dbo.JobDescription', N'subDepartmentId') IS NULL ALTER TABLE [dbo].[JobDescription] ADD [subDepartmentId] INT NULL;

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'JobDescription_subDepartmentId_fkey') ALTER TABLE [dbo].[JobDescription] ADD CONSTRAINT [JobDescription_subDepartmentId_fkey] FOREIGN KEY ([subDepartmentId]) REFERENCES [dbo].[SubDepartment]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'JobDescription_subDepartmentId_idx' AND object_id = OBJECT_ID(N'dbo.JobDescription')) CREATE NONCLUSTERED INDEX [JobDescription_subDepartmentId_idx] ON [dbo].[JobDescription]([subDepartmentId]);

COMMIT TRAN;
