-- Emp ID numbering (Masters > Employee ID): prefix, digits and next number of
-- Employee.oldEmployeeCode, per company, off until a company turns it on.
-- Additive. Safe to run again.
IF COL_LENGTH('dbo.EmployeeCodePolicy', 'empIdAuto') IS NULL
  ALTER TABLE [dbo].[EmployeeCodePolicy] ADD [empIdAuto] BIT NOT NULL CONSTRAINT [EmployeeCodePolicy_empIdAuto_df] DEFAULT 0;

IF COL_LENGTH('dbo.EmployeeCodePolicy', 'empIdPrefix') IS NULL
  ALTER TABLE [dbo].[EmployeeCodePolicy] ADD [empIdPrefix] NVARCHAR(10) NULL;

IF COL_LENGTH('dbo.EmployeeCodePolicy', 'empIdWidth') IS NULL
  ALTER TABLE [dbo].[EmployeeCodePolicy] ADD [empIdWidth] INT NOT NULL CONSTRAINT [EmployeeCodePolicy_empIdWidth_df] DEFAULT 3;

IF COL_LENGTH('dbo.EmployeeCodePolicy', 'empIdNext') IS NULL
  ALTER TABLE [dbo].[EmployeeCodePolicy] ADD [empIdNext] INT NOT NULL CONSTRAINT [EmployeeCodePolicy_empIdNext_df] DEFAULT 1;
