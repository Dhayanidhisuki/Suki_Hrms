-- 20261014210000_approval_chain_stage_requests
--
-- Mispunch, On-Duty, WFH and Permission can follow the approvers set on
-- Masters > Approval Chain Configuration. A request that starts while
-- approvers are set records its stage; NULL keeps the built-in
-- Manager -> HR flow, so every existing row is unaffected. Additive columns.

ALTER TABLE [dbo].[MispunchCorrection] ADD [approvalStage] INT NULL;
ALTER TABLE [dbo].[OnDutyRequest] ADD [approvalStage] INT NULL;
ALTER TABLE [dbo].[WfhRequest] ADD [approvalStage] INT NULL;
ALTER TABLE [dbo].[PermissionRequest] ADD [approvalStage] INT NULL;
