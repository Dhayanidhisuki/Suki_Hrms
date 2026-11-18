-- Attendance -> Salary Processing -> Reports -> Circulate flow (2026-11-18).
--
--   PayrollBatch                  one "Process" click: the employees sent to
--                                 Reports together (Batch 1, Batch 2 ...)
--   PayrollLine.batchId/payStatus per-employee salary credit inside a batch:
--                                 IN_PROGRESS | HOLD | CREDITED
--   PayrollLine.circulated*       payslip released to ESS + mailed
--   PayrollLine.holdByUserId      HR's own hold, kept on recalculation
--   PayrollRun.payslipOnCirculate payslips hidden in ESS until circulated
--                                 (0 on every existing run = unchanged)
--
-- Additive only: a new table, nullable columns, one defaulted BIT column,
-- indexes and foreign keys. Idempotent: every step checks first.

IF OBJECT_ID(N'dbo.PayrollBatch', N'U') IS NULL
    CREATE TABLE [dbo].[PayrollBatch] (
        [id]              INT       NOT NULL IDENTITY(1,1),
        [companyId]       INT       NOT NULL,
        [payrollRunId]    INT       NOT NULL,
        [batchNo]         INT       NOT NULL,
        [createdAt]       DATETIME2 NOT NULL CONSTRAINT [PayrollBatch_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        [createdByUserId] INT       NULL,
        CONSTRAINT [PayrollBatch_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [PayrollBatch_payrollRunId_batchNo_key] UNIQUE NONCLUSTERED ([payrollRunId], [batchNo])
    );
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'PayrollBatch_companyId_idx' AND object_id = OBJECT_ID(N'dbo.PayrollBatch'))
    EXEC(N'CREATE NONCLUSTERED INDEX [PayrollBatch_companyId_idx] ON [dbo].[PayrollBatch]([companyId])');
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'PayrollBatch_companyId_fkey')
    EXEC(N'ALTER TABLE [dbo].[PayrollBatch] ADD CONSTRAINT [PayrollBatch_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION');
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'PayrollBatch_payrollRunId_fkey')
    EXEC(N'ALTER TABLE [dbo].[PayrollBatch] ADD CONSTRAINT [PayrollBatch_payrollRunId_fkey] FOREIGN KEY ([payrollRunId]) REFERENCES [dbo].[PayrollRun]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION');

IF COL_LENGTH(N'dbo.PayrollRun', N'payslipOnCirculate') IS NULL
    ALTER TABLE [dbo].[PayrollRun] ADD [payslipOnCirculate] BIT NOT NULL CONSTRAINT [PayrollRun_payslipOnCirculate_df] DEFAULT 0;

IF COL_LENGTH(N'dbo.PayrollLine', N'holdByUserId') IS NULL
    ALTER TABLE [dbo].[PayrollLine] ADD [holdByUserId] INT NULL;
IF COL_LENGTH(N'dbo.PayrollLine', N'batchId') IS NULL
    ALTER TABLE [dbo].[PayrollLine] ADD [batchId] INT NULL;
IF COL_LENGTH(N'dbo.PayrollLine', N'payStatus') IS NULL
    ALTER TABLE [dbo].[PayrollLine] ADD [payStatus] NVARCHAR(20) NULL;
IF COL_LENGTH(N'dbo.PayrollLine', N'payHoldReason') IS NULL
    ALTER TABLE [dbo].[PayrollLine] ADD [payHoldReason] NVARCHAR(500) NULL;
IF COL_LENGTH(N'dbo.PayrollLine', N'creditedAt') IS NULL
    ALTER TABLE [dbo].[PayrollLine] ADD [creditedAt] DATETIME2 NULL;
IF COL_LENGTH(N'dbo.PayrollLine', N'creditedByUserId') IS NULL
    ALTER TABLE [dbo].[PayrollLine] ADD [creditedByUserId] INT NULL;
IF COL_LENGTH(N'dbo.PayrollLine', N'paymentRef') IS NULL
    ALTER TABLE [dbo].[PayrollLine] ADD [paymentRef] NVARCHAR(100) NULL;
IF COL_LENGTH(N'dbo.PayrollLine', N'circulatedAt') IS NULL
    ALTER TABLE [dbo].[PayrollLine] ADD [circulatedAt] DATETIME2 NULL;
IF COL_LENGTH(N'dbo.PayrollLine', N'circulatedByUserId') IS NULL
    ALTER TABLE [dbo].[PayrollLine] ADD [circulatedByUserId] INT NULL;
IF COL_LENGTH(N'dbo.PayrollLine', N'payslipMailedAt') IS NULL
    ALTER TABLE [dbo].[PayrollLine] ADD [payslipMailedAt] DATETIME2 NULL;
IF COL_LENGTH(N'dbo.PayrollLine', N'payslipMailError') IS NULL
    ALTER TABLE [dbo].[PayrollLine] ADD [payslipMailError] NVARCHAR(500) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'PayrollLine_batchId_idx' AND object_id = OBJECT_ID(N'dbo.PayrollLine'))
    EXEC(N'CREATE NONCLUSTERED INDEX [PayrollLine_batchId_idx] ON [dbo].[PayrollLine]([batchId])');
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'PayrollLine_batchId_fkey')
    EXEC(N'ALTER TABLE [dbo].[PayrollLine] ADD CONSTRAINT [PayrollLine_batchId_fkey] FOREIGN KEY ([batchId]) REFERENCES [dbo].[PayrollBatch]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION');
