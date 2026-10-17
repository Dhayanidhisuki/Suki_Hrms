-- 20261017150000_ot_plan_max_hours_decimal
--
-- OTPlan.maxOtHoursPerDay accepts decimal hours (2.5) as well as whole
-- hours; was INT. FLOAT keeps the Prisma type a plain number, so the OT
-- calculation (hours × 60 → minutes) is unchanged. Existing values carry
-- over as-is. Idempotent.
--
-- Apply with: node scripts/apply-migration.mjs 20261017150000_ot_plan_max_hours_decimal --apply
-- (each statement runs on its own; no BEGIN TRY / GO blocks here).

IF EXISTS (
    SELECT 1 FROM sys.columns c JOIN sys.types t ON c.user_type_id = t.user_type_id
    WHERE c.object_id = OBJECT_ID('dbo.OTPlan') AND c.name = 'maxOtHoursPerDay' AND t.name = 'int'
)
    ALTER TABLE [dbo].[OTPlan] ALTER COLUMN [maxOtHoursPerDay] FLOAT NULL;
