-- WorkflowRequest.requestNo was NVARCHAR(30), but the <TYPE>/<FY>/<serial>
-- format overflows it for longer request type codes (EMP_DESIGNATION_CHANGE
-- produces 34 chars) — found 2026-10-06 submitting a real designation-change
-- request. Widened to 50. SQL Server requires dropping the dependent unique
-- constraint before ALTER COLUMN, then recreating it identically.
BEGIN TRY
BEGIN TRAN;

ALTER TABLE [dbo].[WorkflowRequest] DROP CONSTRAINT [WorkflowRequest_companyId_requestNo_key];

ALTER TABLE [dbo].[WorkflowRequest] ALTER COLUMN [requestNo] NVARCHAR(50) NOT NULL;

ALTER TABLE [dbo].[WorkflowRequest] ADD CONSTRAINT [WorkflowRequest_companyId_requestNo_key] UNIQUE NONCLUSTERED ([companyId], [requestNo]);

COMMIT TRAN;
END TRY
BEGIN CATCH
IF @@TRANCOUNT > 0 ROLLBACK TRAN;
THROW
END CATCH
