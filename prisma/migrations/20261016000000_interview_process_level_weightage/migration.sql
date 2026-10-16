-- Interview Process rounds: add a per-round weightage so round scores can
-- be combined into one overall pass score (passScore = 100 - weightage).
-- Idempotent, single nullable-safe column with a default so existing rows
-- don't need a backfill.
-- No BEGIN TRY/CATCH: scripts/apply-migration.mjs runs each statement in its
-- own transaction.

IF COL_LENGTH('dbo.InterviewProcessLevel', 'weightage') IS NULL
    ALTER TABLE [dbo].[InterviewProcessLevel] ADD [weightage] DECIMAL(5,2) NOT NULL DEFAULT 0;
