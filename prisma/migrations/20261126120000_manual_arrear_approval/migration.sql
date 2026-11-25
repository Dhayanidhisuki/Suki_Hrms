-- Manual Arrears follow Masters > Approval Chain > Manual Arrears.
--   approvalStage   the approver a pending arrear is waiting for (NULL = built-in HR approval)
--   approvalHistory JSON: who added, approved or rejected it, and when
-- Additive. Safe to run again.
IF COL_LENGTH('dbo.ManualArrear', 'approvalStage') IS NULL
  ALTER TABLE [dbo].[ManualArrear] ADD [approvalStage] INT NULL;

IF COL_LENGTH('dbo.ManualArrear', 'approvalHistory') IS NULL
  ALTER TABLE [dbo].[ManualArrear] ADD [approvalHistory] NVARCHAR(MAX) NULL;
