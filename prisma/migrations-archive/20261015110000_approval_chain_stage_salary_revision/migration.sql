-- 20261015110000_approval_chain_stage_salary_revision
--
-- Salary Revision follows Masters > Approval Chain Configuration. approvalStage
-- records the stage of a request submitted while approvers are set (NULL = the
-- built-in Reporting Manager -> HR steps). heldFromStatus remembers which
-- pending step a revision put on Hold returns to. Additive nullable columns.

ALTER TABLE [dbo].[SalaryRevisionRequest] ADD [approvalStage] INT NULL, [heldFromStatus] NVARCHAR(20) NULL;
