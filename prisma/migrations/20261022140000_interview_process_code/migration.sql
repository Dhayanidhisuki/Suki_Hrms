-- 20261022140000_interview_process_code
--
-- Interview Process gets a "Process ID" that the user types (like the codes on
-- the other recruitment masters). Nullable so existing processes keep working;
-- the form asks for one the next time such a process is edited.
-- Uniqueness is among LIVE processes only (a soft-deleted process frees its ID),
-- via a filtered unique index — Prisma's @unique cannot express that.
-- Additive and idempotent. NOT APPLIED — run only when approved:
--
-- Apply with: node scripts/apply-migration.mjs 20261022140000_interview_process_code --apply
--
-- The index references the new column, so it runs through EXEC (compiled only
-- after the column exists — same reason as 20261021100000_petrol_claim).

IF COL_LENGTH('dbo.InterviewProcess', 'processCode') IS NULL
    ALTER TABLE [dbo].[InterviewProcess] ADD [processCode] NVARCHAR(30) NULL;

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_InterviewProcess_processCode' AND object_id = OBJECT_ID('dbo.InterviewProcess'))
    EXEC('CREATE UNIQUE NONCLUSTERED INDEX [UX_InterviewProcess_processCode] ON [dbo].[InterviewProcess]([processCode]) WHERE [processCode] IS NOT NULL AND [deletedAt] IS NULL');
