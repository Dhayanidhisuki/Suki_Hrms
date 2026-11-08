-- 20261017100000_benefit_request
--
-- Employee-raised benefit enrolment requests (ESS → My Benefits → "Request a
-- benefit"), decided by HR on Approvals → Benefit Requests (flow
-- BENEFIT_REQUEST). Approval creates / re-activates the EmployeeBenefit row;
-- rejection records decisionRemarks only. Additive — nothing existing changes.
--
-- Apply with: node scripts/apply-migration.mjs 20261017100000_benefit_request --apply
-- (each statement runs on its own; no BEGIN TRY / GO blocks here).

CREATE TABLE [dbo].[BenefitRequest] (
    [id] INT IDENTITY(1,1) NOT NULL,
    [companyId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [benefitRateId] INT NOT NULL,
    [reason] NVARCHAR(500) NOT NULL,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [BenefitRequest_status_df] DEFAULT 'PENDING',
    [requestedAt] DATETIME2 NOT NULL CONSTRAINT [BenefitRequest_requestedAt_df] DEFAULT CURRENT_TIMESTAMP,
    [decidedAt] DATETIME2 NULL,
    [decidedByUserId] INT NULL,
    [decisionRemarks] NVARCHAR(500) NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [BenefitRequest_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [BenefitRequest_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [BenefitRequest_pkey] PRIMARY KEY CLUSTERED ([id])
);

CREATE NONCLUSTERED INDEX [BenefitRequest_companyId_status_idx] ON [dbo].[BenefitRequest]([companyId], [status]);

CREATE NONCLUSTERED INDEX [BenefitRequest_employeeId_idx] ON [dbo].[BenefitRequest]([employeeId]);

CREATE NONCLUSTERED INDEX [BenefitRequest_benefitRateId_idx] ON [dbo].[BenefitRequest]([benefitRateId]);

ALTER TABLE [dbo].[BenefitRequest] ADD CONSTRAINT [BenefitRequest_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE [dbo].[BenefitRequest] ADD CONSTRAINT [BenefitRequest_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE [dbo].[BenefitRequest] ADD CONSTRAINT [BenefitRequest_benefitRateId_fkey] FOREIGN KEY ([benefitRateId]) REFERENCES [dbo].[BenefitRateByEmployeeType]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE [dbo].[BenefitRequest] ADD CONSTRAINT [BenefitRequest_decidedByUserId_fkey] FOREIGN KEY ([decidedByUserId]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
