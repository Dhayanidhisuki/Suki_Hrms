-- 20261107120000_security_hardening
--
-- Security audit 2026-11-07 (docs/SECURITY_AUDIT_2026-11-07.md).
--   H1  User.sessionVersion - bumped on logout / "log out all devices", so a
--       copied session token stops working at once.
--   H6  Candidate.companyId and JobPosting.companyId - recruitment was shared
--       across every company of an install. Back-filled from the requisition,
--       then from the user who created the row.
--   M5  Wider columns so bank account numbers and Aadhaar numbers can be stored
--       encrypted (AES-256-GCM, "enc:v1:" prefix, src/lib/fieldEncryption.ts),
--       plus Candidate.aadhaarHash for the duplicate-candidate check.
--       Existing plaintext values keep working - the app reads both - and
--       scripts/encrypt-sensitive-fields.mjs encrypts them afterwards.
--
-- Additive and idempotent. No data is removed. Column widening only grows
-- NVARCHAR length. Deploy order: apply this BEFORE starting the new app build.
--
-- Apply with: node scripts/apply-migration.mjs 20261107120000_security_hardening --apply

IF COL_LENGTH('dbo.User', 'sessionVersion') IS NULL
    ALTER TABLE [dbo].[User] ADD [sessionVersion] INT NOT NULL CONSTRAINT [User_sessionVersion_df] DEFAULT 0;

IF COL_LENGTH('dbo.Candidate', 'companyId') IS NULL
    ALTER TABLE [dbo].[Candidate] ADD [companyId] INT NULL;

IF COL_LENGTH('dbo.JobPosting', 'companyId') IS NULL
    ALTER TABLE [dbo].[JobPosting] ADD [companyId] INT NULL;

IF COL_LENGTH('dbo.Candidate', 'aadhaarHash') IS NULL
    ALTER TABLE [dbo].[Candidate] ADD [aadhaarHash] NVARCHAR(64) NULL;

-- The UPDATEs below read columns that this same file adds above. SQL Server compiles a
-- whole batch before running it, so a bare UPDATE on a column that does not exist yet fails
-- with "Invalid column name" on a database that lacks the columns (an empty database built
-- by `prisma migrate deploy`). Each UPDATE therefore runs through EXEC(N'...'), which
-- compiles when it runs, after the ALTERs. Same statements, same effect on a live database.
-- (No ';' inside the strings: scripts/apply-migration.mjs splits on ';'.)
EXEC(N'UPDATE jp SET jp.[companyId] = r.[companyId]
    FROM [dbo].[JobPosting] jp
    JOIN [dbo].[ManpowerRequisition] r ON r.[id] = jp.[requisitionId]
    WHERE jp.[companyId] IS NULL AND r.[companyId] IS NOT NULL');

EXEC(N'UPDATE jp SET jp.[companyId] = u.[companyId]
    FROM [dbo].[JobPosting] jp
    JOIN [dbo].[User] u ON u.[id] = jp.[createdByUserId]
    WHERE jp.[companyId] IS NULL AND u.[companyId] IS NOT NULL');

EXEC(N'UPDATE c SET c.[companyId] = jp.[companyId]
    FROM [dbo].[Candidate] c
    JOIN [dbo].[JobPosting] jp ON jp.[id] = c.[jobPostingId]
    WHERE c.[companyId] IS NULL AND jp.[companyId] IS NOT NULL');

EXEC(N'UPDATE c SET c.[companyId] = u.[companyId]
    FROM [dbo].[Candidate] c
    JOIN [dbo].[User] u ON u.[id] = c.[createdById]
    WHERE c.[companyId] IS NULL AND u.[companyId] IS NOT NULL');

-- Single-company installs: anything still unassigned belongs to that company.
EXEC(N'UPDATE [dbo].[Candidate] SET [companyId] = (SELECT MIN([id]) FROM [dbo].[Company] WHERE [deletedAt] IS NULL)
    WHERE [companyId] IS NULL AND (SELECT COUNT(*) FROM [dbo].[Company] WHERE [deletedAt] IS NULL) = 1');

EXEC(N'UPDATE [dbo].[JobPosting] SET [companyId] = (SELECT MIN([id]) FROM [dbo].[Company] WHERE [deletedAt] IS NULL)
    WHERE [companyId] IS NULL AND (SELECT COUNT(*) FROM [dbo].[Company] WHERE [deletedAt] IS NULL) = 1');

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'Candidate_companyId_fkey')
    ALTER TABLE [dbo].[Candidate] ADD CONSTRAINT [Candidate_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'JobPosting_companyId_fkey')
    ALTER TABLE [dbo].[JobPosting] ADD CONSTRAINT [JobPosting_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'Candidate_companyId_idx' AND object_id = OBJECT_ID('dbo.Candidate'))
    CREATE NONCLUSTERED INDEX [Candidate_companyId_idx] ON [dbo].[Candidate]([companyId]);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'JobPosting_companyId_idx' AND object_id = OBJECT_ID('dbo.JobPosting'))
    CREATE NONCLUSTERED INDEX [JobPosting_companyId_idx] ON [dbo].[JobPosting]([companyId]);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'Candidate_aadhaarHash_idx' AND object_id = OBJECT_ID('dbo.Candidate'))
    CREATE NONCLUSTERED INDEX [Candidate_aadhaarHash_idx] ON [dbo].[Candidate]([aadhaarHash]);

ALTER TABLE [dbo].[EmployeeBankDetail] ALTER COLUMN [accountNumber] NVARCHAR(255) NULL;
ALTER TABLE [dbo].[Candidate] ALTER COLUMN [aadhaar] NVARCHAR(255) NULL;
ALTER TABLE [dbo].[EsiApplication] ALTER COLUMN [aadhaar] NVARCHAR(255) NULL;
ALTER TABLE [dbo].[EsiApplication] ALTER COLUMN [bankAccount] NVARCHAR(255) NULL;
ALTER TABLE [dbo].[PfNomination] ALTER COLUMN [aadhaar] NVARCHAR(255) NULL;
