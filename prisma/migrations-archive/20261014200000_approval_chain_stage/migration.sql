-- 20261014200000_approval_chain_stage
--
-- Leave and OT can follow the approvers set on Masters > Approval Chain
-- Configuration. A request that enters its flow while approvers are set
-- records the stage it is at; NULL keeps the built-in Manager -> HR flow,
-- so every existing row is unaffected. Additive nullable columns.

ALTER TABLE [dbo].[LeaveApplication] ADD [approvalStage] INT NULL;
ALTER TABLE [dbo].[DailyAttendance] ADD [otApprovalStage] INT NULL;
