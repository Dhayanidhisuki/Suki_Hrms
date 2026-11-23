-- 20261123140000_user_login_channel
--
-- User.loginChannel: where a login may sign in — BOTH (default), WEB (the
-- website only) or APP (the HRMS mobile app only). Set on Admin › Users.
--
-- Additive and idempotent: one column, default 'BOTH', so every existing
-- login keeps working exactly as today.
-- Apply with: node scripts/apply-migration.mjs 20261123140000_user_login_channel --apply

IF COL_LENGTH('dbo.User', 'loginChannel') IS NULL
    ALTER TABLE [dbo].[User]
        ADD [loginChannel] NVARCHAR(10) NOT NULL CONSTRAINT [User_loginChannel_df] DEFAULT 'BOTH';
