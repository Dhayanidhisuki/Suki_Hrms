-- 20261014220000_approval_flow_setting
--
-- Live / Hold per approval flow (Masters > Approval Chain Configuration).
-- No row = LIVE, so every flow keeps working until an admin puts it on hold.

CREATE TABLE [dbo].[ApprovalFlowSetting] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [module] NVARCHAR(50) NOT NULL,
    [status] NVARCHAR(10) NOT NULL CONSTRAINT [ApprovalFlowSetting_status_df] DEFAULT 'LIVE',
    [updatedByUserId] INT NULL,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [ApprovalFlowSetting_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [ApprovalFlowSetting_companyId_module_key] UNIQUE NONCLUSTERED ([companyId], [module])
);
