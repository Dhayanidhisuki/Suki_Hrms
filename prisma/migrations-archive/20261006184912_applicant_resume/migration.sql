-- Recruitment > Applicants: resume upload field (view/download icons on the list).
-- Hand-scoped migration: the live DB has drifted from migration history, so
-- this file contains ONLY the objects this change adds. Idempotent guards so
-- it is safe on environments where the columns may already exist.
-- No BEGIN TRY/CATCH wrapper: scripts/apply-migration.mjs splits this file
-- on bare semicolons and runs each statement separately inside its own
-- Prisma transaction, so a TRY/CATCH spanning statements doesn't survive
-- that split — the surrounding $transaction already gives atomicity.

IF COL_LENGTH('dbo.RecruitmentApplicant', 'resumePath') IS NULL
    ALTER TABLE [dbo].[RecruitmentApplicant] ADD [resumePath] NVARCHAR(255);

IF COL_LENGTH('dbo.RecruitmentApplicant', 'resumeFileName') IS NULL
    ALTER TABLE [dbo].[RecruitmentApplicant] ADD [resumeFileName] NVARCHAR(255);
