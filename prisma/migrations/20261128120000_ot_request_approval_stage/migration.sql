-- OT requests raised by employees follow Masters > Approval Chain: the step the
-- request is at. NULL = not placed on a flow yet. Safe to run again.

IF COL_LENGTH('dbo.OTRequest', 'approvalStage') IS NULL
  ALTER TABLE [dbo].[OTRequest] ADD [approvalStage] INT NULL;
