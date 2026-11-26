-- 1. Pay Components: "Cut for LOP days" (off = same amount every month, e.g.
--    Medical Insurance). Default on keeps today's payroll.
-- 2. Leave Master: employee may request cash for unused days.
-- 3. Comp-Off Policy: use-by days, request cut-off, leave / cash / either,
--    encashment rate basis; and the employee's cash request table.
-- Defaults keep today's behaviour. Safe to run again.

IF COL_LENGTH('dbo.SalaryComponent', 'cutForLop') IS NULL
  ALTER TABLE [dbo].[SalaryComponent] ADD [cutForLop] BIT NOT NULL CONSTRAINT [SalaryComponent_cutForLop_df] DEFAULT 1;

IF COL_LENGTH('dbo.LeaveMaster', 'encashOnRequest') IS NULL
  ALTER TABLE [dbo].[LeaveMaster] ADD [encashOnRequest] BIT NOT NULL CONSTRAINT [LeaveMaster_encashOnRequest_df] DEFAULT 0;

IF COL_LENGTH('dbo.CompOffPolicy', 'useWithinDays') IS NULL
  ALTER TABLE [dbo].[CompOffPolicy] ADD [useWithinDays] INT NULL;
IF COL_LENGTH('dbo.CompOffPolicy', 'requestCloseDays') IS NULL
  ALTER TABLE [dbo].[CompOffPolicy] ADD [requestCloseDays] INT NOT NULL CONSTRAINT [CompOffPolicy_requestCloseDays_df] DEFAULT 0;
IF COL_LENGTH('dbo.CompOffPolicy', 'unusedAction') IS NULL
  ALTER TABLE [dbo].[CompOffPolicy] ADD [unusedAction] NVARCHAR(12) NOT NULL CONSTRAINT [CompOffPolicy_unusedAction_df] DEFAULT 'LEAVE_ONLY';
IF COL_LENGTH('dbo.CompOffPolicy', 'encashRateBasis') IS NULL
  ALTER TABLE [dbo].[CompOffPolicy] ADD [encashRateBasis] NVARCHAR(10) NOT NULL CONSTRAINT [CompOffPolicy_encashRateBasis_df] DEFAULT 'GROSS';

IF OBJECT_ID('dbo.CompOffEncashRequest', 'U') IS NULL
  CREATE TABLE [dbo].[CompOffEncashRequest] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [creditTxnId] INT NOT NULL,
    [workedDate] DATE NOT NULL,
    [useBy] DATE NOT NULL,
    [days] DECIMAL(4,2) NOT NULL CONSTRAINT [CompOffEncashRequest_days_df] DEFAULT 1,
    [reason] NVARCHAR(500) NULL,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [CompOffEncashRequest_status_df] DEFAULT 'pending_manager',
    [managerActionByUserId] INT NULL,
    [managerActionAt] DATETIME2 NULL,
    [hrActionByUserId] INT NULL,
    [hrActionAt] DATETIME2 NULL,
    [rejectionReason] NVARCHAR(500) NULL,
    [amount] DECIMAL(18,2) NULL,
    [payrollRunId] INT NULL,
    [paidAt] DATETIME2 NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [CompOffEncashRequest_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [CompOffEncashRequest_pkey] PRIMARY KEY CLUSTERED ([id])
  );

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'CompOffEncashRequest_companyId_status_idx')
  CREATE NONCLUSTERED INDEX [CompOffEncashRequest_companyId_status_idx] ON [dbo].[CompOffEncashRequest]([companyId], [status]);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'CompOffEncashRequest_employeeId_status_idx')
  CREATE NONCLUSTERED INDEX [CompOffEncashRequest_employeeId_status_idx] ON [dbo].[CompOffEncashRequest]([employeeId], [status]);
