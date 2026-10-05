-- gatePassNo is generated per company (companyId-scoped sequence) but was
-- globally unique — a company whose numbering collided with another's got a
-- 500 on create. Same pattern as GateNumberRegister.gnrNo.
ALTER TABLE [dbo].[VisitorGatePass] DROP CONSTRAINT [VisitorGatePass_gatePassNo_key];
ALTER TABLE [dbo].[VisitorGatePass] ADD CONSTRAINT [VisitorGatePass_companyId_gatePassNo_key] UNIQUE ([companyId],[gatePassNo]);
