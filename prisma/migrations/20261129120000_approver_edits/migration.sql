-- Approver changes (2026-11-29): approvers may change a request's values before
-- approving (OT pay, permission time, mis-punch time, comp-off days, leave type
-- per day). ApprovalEdit keeps what was changed, by whom, at which step.
-- LeaveSandwichConfig holds each company's sandwich rule (Masters > Leave Masters).
-- Additive only: two new tables, no change to existing ones. Every statement checks
-- first, so running it twice is harmless.
-- Apply with: node scripts/apply-migration.mjs 20261129120000_approver_edits [--apply]

SET XACT_ABORT ON;
BEGIN TRAN;

IF OBJECT_ID(N'dbo.ApprovalEdit', N'U') IS NULL CREATE TABLE [dbo].[ApprovalEdit] ([id] INT NOT NULL IDENTITY(1,1), [companyId] INT NOT NULL, [flow] NVARCHAR(20) NOT NULL, [requestId] INT NOT NULL, [field] NVARCHAR(30) NOT NULL, [fromValue] NVARCHAR(MAX) NULL, [toValue] NVARCHAR(MAX) NULL, [stageLabel] NVARCHAR(80) NULL, [changedByUserId] INT NOT NULL, [changedAt] DATETIME2 NOT NULL CONSTRAINT [ApprovalEdit_changedAt_df] DEFAULT CURRENT_TIMESTAMP, CONSTRAINT [ApprovalEdit_pkey] PRIMARY KEY CLUSTERED ([id]));
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ApprovalEdit_flow_requestId_idx' AND object_id = OBJECT_ID(N'dbo.ApprovalEdit')) CREATE NONCLUSTERED INDEX [ApprovalEdit_flow_requestId_idx] ON [dbo].[ApprovalEdit]([flow], [requestId]);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ApprovalEdit_companyId_idx' AND object_id = OBJECT_ID(N'dbo.ApprovalEdit')) CREATE NONCLUSTERED INDEX [ApprovalEdit_companyId_idx] ON [dbo].[ApprovalEdit]([companyId]);

IF OBJECT_ID(N'dbo.LeaveSandwichConfig', N'U') IS NULL CREATE TABLE [dbo].[LeaveSandwichConfig] ([id] INT NOT NULL IDENTITY(1,1), [companyId] INT NOT NULL, [acrossRequests] BIT NOT NULL CONSTRAINT [LeaveSandwichConfig_acrossRequests_df] DEFAULT 0, [mixedTypes] NVARCHAR(12) NOT NULL CONSTRAINT [LeaveSandwichConfig_mixedTypes_df] DEFAULT 'LOP_WINS', [holidays] NVARCHAR(16) NOT NULL CONSTRAINT [LeaveSandwichConfig_holidays_df] DEFAULT 'LIKE_WEEKLY_OFF', [updatedByUserId] INT NULL, [createdAt] DATETIME2 NOT NULL CONSTRAINT [LeaveSandwichConfig_createdAt_df] DEFAULT CURRENT_TIMESTAMP, [updatedAt] DATETIME2 NOT NULL, CONSTRAINT [LeaveSandwichConfig_pkey] PRIMARY KEY CLUSTERED ([id]), CONSTRAINT [LeaveSandwichConfig_companyId_key] UNIQUE NONCLUSTERED ([companyId]));

COMMIT TRAN;
