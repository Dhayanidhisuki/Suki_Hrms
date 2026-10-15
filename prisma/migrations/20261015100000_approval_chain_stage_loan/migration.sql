-- 20261015100000_approval_chain_stage_loan
--
-- Loans can follow the approvers set on Masters > Approval Chain
-- Configuration. NULL keeps the built-in single HR step. Additive column.

ALTER TABLE [dbo].[Loan] ADD [approvalStage] INT NULL;
