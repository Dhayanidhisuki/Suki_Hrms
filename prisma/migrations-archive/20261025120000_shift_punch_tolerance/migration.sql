-- 20261025120000_shift_punch_tolerance
--
-- How far (minutes) a punch-in may be from a shift's start for the biometric
-- sync to match the punch to that shift. Set per shift in Masters > Shift
-- Masters; a punch outside every shift's tolerance is flagged to HR.
-- Additive and idempotent. NOT APPLIED — run only when approved:
--
-- Apply with: node scripts/apply-migration.mjs 20261025120000_shift_punch_tolerance --apply

IF COL_LENGTH('dbo.ShiftMaster', 'punchToleranceMinutes') IS NULL
    ALTER TABLE [dbo].[ShiftMaster] ADD [punchToleranceMinutes] INT NOT NULL CONSTRAINT [ShiftMaster_punchToleranceMinutes_df] DEFAULT 180;
