-- 20261123160000_company_login_limits
--
-- Company.webLoginLimit / appLoginLimit: how many active web / app logins a
-- company may hold, set by superadmin (Superadmin › Companies). NULL = no
-- limit, so every company keeps working as today until a limit is set.
--
-- Additive and idempotent: two nullable columns.
-- Apply with: node scripts/apply-migration.mjs 20261123160000_company_login_limits --apply

IF COL_LENGTH('dbo.Company', 'webLoginLimit') IS NULL
    ALTER TABLE [dbo].[Company] ADD [webLoginLimit] INT NULL;

IF COL_LENGTH('dbo.Company', 'appLoginLimit') IS NULL
    ALTER TABLE [dbo].[Company] ADD [appLoginLimit] INT NULL;
