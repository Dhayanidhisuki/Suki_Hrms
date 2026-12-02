-- Comp-Off master: how many days BEFORE the day worked the date off may be
-- taken (Masters > Leave > Comp-Off, "Date off can be taken up to N days
-- before the day worked"). NULL = no limit (the behaviour until now);
-- 0 = never before the day worked. Nullable, no default, so existing rows
-- keep working unchanged. Safe to run again.
--
-- Apply with: node scripts/apply-migration.mjs 20261202120000_comp_off_off_before_days --apply

IF COL_LENGTH('dbo.CompOffPolicy', 'offBeforeDays') IS NULL
    ALTER TABLE [dbo].[CompOffPolicy] ADD [offBeforeDays] INT NULL;
