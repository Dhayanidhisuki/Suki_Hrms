-- 20261123120000_employee_web_punch_anywhere
--
-- Employee.webPunchAnywhere: the web punch skips the attendance-site location
-- check for this employee. Their attendance sites stay, so the sites still
-- decide which device they belong to (Daily Attendance > Punched by source).
--
-- Additive and idempotent: one column with default 0. Code without it ignores
-- the column; everyone keeps today's behaviour until HR ticks the option.
-- Apply with: node scripts/apply-migration.mjs 20261123120000_employee_web_punch_anywhere --apply

IF COL_LENGTH('dbo.Employee', 'webPunchAnywhere') IS NULL
    ALTER TABLE [dbo].[Employee]
        ADD [webPunchAnywhere] BIT NOT NULL CONSTRAINT [Employee_webPunchAnywhere_df] DEFAULT 0;
