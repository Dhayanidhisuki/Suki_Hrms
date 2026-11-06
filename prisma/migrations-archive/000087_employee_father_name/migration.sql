-- Add fatherName on Employee (Basic Details). middleName is kept for legacy rows.
IF COL_LENGTH('dbo.Employee', 'fatherName') IS NULL
  ALTER TABLE [dbo].[Employee] ADD [fatherName] NVARCHAR(100) NULL;
