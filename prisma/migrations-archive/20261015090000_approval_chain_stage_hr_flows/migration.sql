-- 20261015090000_approval_chain_stage_hr_flows
--
-- Comp-Off Claim, OT <-> Comp-Off Conversion, LOM and Leave Conflict can follow
-- the approvers set on Masters > Approval Chain Configuration. A request that
-- starts while approvers are set records its stage; NULL keeps the built-in
-- single HR step, so existing rows are unaffected. Additive nullable columns.

ALTER TABLE [dbo].[CompOffRequest] ADD [approvalStage] INT NULL;
ALTER TABLE [dbo].[OtConversionRequest] ADD [approvalStage] INT NULL;
ALTER TABLE [dbo].[DailyAttendance] ADD [lomApprovalStage] INT NULL, [leaveConflictStage] INT NULL;
