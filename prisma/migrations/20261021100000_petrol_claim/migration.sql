-- 20261021100000_petrol_claim
--
-- Multi-day petrol expense claims (ESS > My Benefits > Petrol claim):
--   * PetrolClaim — one row per submission (vehicle, rate, totals, optional
--     supporting document under uploads/petrol/<claimId>/, HR decision).
--   * PetrolAllowanceEntry.claimId — the per-day rows now belong to a claim;
--     NULL for the older one-day-at-a-time submissions. Payroll keeps summing
--     APPROVED days' approvedAmount, unchanged.
-- Additive and idempotent.
--
-- Safe as ONE batch (`prisma migrate deploy`): the index and foreign key on the
-- newly added PetrolAllowanceEntry.claimId column run through EXEC, so SQL
-- Server compiles them only after the column exists (see
-- 20261017130000_sub_category_code for why).
--
-- Apply with: npx prisma migrate deploy
--         or: node scripts/apply-migration.mjs 20261021100000_petrol_claim --apply

IF OBJECT_ID('dbo.PetrolClaim', 'U') IS NULL
CREATE TABLE [dbo].[PetrolClaim] (
    [id] INT IDENTITY(1,1) NOT NULL,
    [companyId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [benefitRateId] INT NOT NULL,
    [vehicleType] NVARCHAR(10) NOT NULL,
    [ratePerKm] DECIMAL(18,2) NOT NULL,
    [dayCount] INT NOT NULL,
    [totalKm] DECIMAL(10,2) NOT NULL,
    [eligibleAmount] DECIMAL(18,2) NOT NULL,
    [approvedAmount] DECIMAL(18,2) NOT NULL CONSTRAINT [PetrolClaim_approvedAmount_df] DEFAULT 0,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [PetrolClaim_status_df] DEFAULT 'PENDING',
    [remarks] NVARCHAR(500) NULL,
    [attachmentPath] NVARCHAR(500) NULL,
    [attachmentName] NVARCHAR(255) NULL,
    [attachmentType] NVARCHAR(100) NULL,
    [attachmentSize] INT NULL,
    [decidedByUserId] INT NULL,
    [decidedAt] DATETIME2 NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [PetrolClaim_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [PetrolClaim_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [PetrolClaim_pkey] PRIMARY KEY CLUSTERED ([id])
);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'PetrolClaim_companyId_status_idx' AND object_id = OBJECT_ID('dbo.PetrolClaim'))
    CREATE NONCLUSTERED INDEX [PetrolClaim_companyId_status_idx] ON [dbo].[PetrolClaim]([companyId], [status]);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'PetrolClaim_employeeId_idx' AND object_id = OBJECT_ID('dbo.PetrolClaim'))
    CREATE NONCLUSTERED INDEX [PetrolClaim_employeeId_idx] ON [dbo].[PetrolClaim]([employeeId]);

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'PetrolClaim_employeeId_fkey')
    ALTER TABLE [dbo].[PetrolClaim] ADD CONSTRAINT [PetrolClaim_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

IF COL_LENGTH('dbo.PetrolAllowanceEntry', 'claimId') IS NULL
    ALTER TABLE [dbo].[PetrolAllowanceEntry] ADD [claimId] INT NULL;

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'PetrolAllowanceEntry_claimId_idx' AND object_id = OBJECT_ID('dbo.PetrolAllowanceEntry'))
    EXEC('CREATE NONCLUSTERED INDEX [PetrolAllowanceEntry_claimId_idx] ON [dbo].[PetrolAllowanceEntry]([claimId])');

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'PetrolAllowanceEntry_claimId_fkey')
    EXEC('ALTER TABLE [dbo].[PetrolAllowanceEntry] ADD CONSTRAINT [PetrolAllowanceEntry_claimId_fkey] FOREIGN KEY ([claimId]) REFERENCES [dbo].[PetrolClaim]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION');
