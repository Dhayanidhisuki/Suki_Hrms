-- 20261022100000_recruitment_requisition_approval
--
-- Recruitment BRD gap-fill, batch 3:
--   * ManpowerRequisition   — department headcount request with a unique
--                             MRF/YYYY/NNNN number; approved through the
--                             Recruitment Approval Matrix, then converted to a
--                             Job Opening (JobPosting.requisitionId / jobCode).
--   * RecruitmentApproval   — one row per approval step of a request (a
--                             requisition or an interview-result override),
--                             built from the matrix at submit time.
--   * InterviewEvaluationSummary — override columns: when the interviewer's
--                             recommendation contradicts the calculated
--                             Pass/Fail the outcome waits for approval.
-- Additive and idempotent. NOT APPLIED — run only when approved:
--
-- Apply with: npx prisma migrate deploy
--         or: node scripts/apply-migration.mjs 20261022100000_recruitment_requisition_approval --apply
--
-- Statements that reference columns added earlier in this same file run through
-- EXEC, so SQL Server compiles them only after the column exists (same reason
-- as 20261021100000_petrol_claim).

/* ------------------------------------------------------------ ManpowerRequisition */

IF OBJECT_ID('dbo.ManpowerRequisition', 'U') IS NULL
CREATE TABLE [dbo].[ManpowerRequisition] (
    [id] INT IDENTITY(1,1) NOT NULL,
    [requisitionNo] NVARCHAR(30) NOT NULL,
    [companyId] INT NULL,
    [title] NVARCHAR(200) NOT NULL,
    [departmentId] INT NOT NULL,
    [designationId] INT NOT NULL,
    [vacancies] INT NOT NULL CONSTRAINT [ManpowerRequisition_vacancies_df] DEFAULT 1,
    [employmentType] NVARCHAR(30) NULL,
    [locationId] INT NULL,
    [recruitmentType] NVARCHAR(20) NOT NULL CONSTRAINT [ManpowerRequisition_recruitmentType_df] DEFAULT 'New',
    [requiredByDate] DATE NULL,
    [justification] NVARCHAR(1000) NULL,
    [minExperienceYears] DECIMAL(4,1) NULL,
    [maxExperienceYears] DECIMAL(4,1) NULL,
    [minSalary] DECIMAL(18,2) NULL,
    [maxSalary] DECIMAL(18,2) NULL,
    [jdId] INT NULL,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [ManpowerRequisition_status_df] DEFAULT 'Draft',
    [approvalRound] INT NOT NULL CONSTRAINT [ManpowerRequisition_approvalRound_df] DEFAULT 0,
    [rejectionReason] NVARCHAR(500) NULL,
    [submittedAt] DATETIME2 NULL,
    [decidedAt] DATETIME2 NULL,
    [raisedByUserId] INT NULL,
    [deletedAt] DATETIME2 NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ManpowerRequisition_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [ManpowerRequisition_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [ManpowerRequisition_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [ManpowerRequisition_requisitionNo_key] UNIQUE NONCLUSTERED ([requisitionNo])
);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ManpowerRequisition_departmentId_idx' AND object_id = OBJECT_ID('dbo.ManpowerRequisition'))
    CREATE NONCLUSTERED INDEX [ManpowerRequisition_departmentId_idx] ON [dbo].[ManpowerRequisition]([departmentId]);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ManpowerRequisition_designationId_idx' AND object_id = OBJECT_ID('dbo.ManpowerRequisition'))
    CREATE NONCLUSTERED INDEX [ManpowerRequisition_designationId_idx] ON [dbo].[ManpowerRequisition]([designationId]);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ManpowerRequisition_status_idx' AND object_id = OBJECT_ID('dbo.ManpowerRequisition'))
    CREATE NONCLUSTERED INDEX [ManpowerRequisition_status_idx] ON [dbo].[ManpowerRequisition]([status]);

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'ManpowerRequisition_departmentId_fkey')
    ALTER TABLE [dbo].[ManpowerRequisition] ADD CONSTRAINT [ManpowerRequisition_departmentId_fkey] FOREIGN KEY ([departmentId]) REFERENCES [dbo].[Department]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'ManpowerRequisition_designationId_fkey')
    ALTER TABLE [dbo].[ManpowerRequisition] ADD CONSTRAINT [ManpowerRequisition_designationId_fkey] FOREIGN KEY ([designationId]) REFERENCES [dbo].[Designation]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'ManpowerRequisition_locationId_fkey')
    ALTER TABLE [dbo].[ManpowerRequisition] ADD CONSTRAINT [ManpowerRequisition_locationId_fkey] FOREIGN KEY ([locationId]) REFERENCES [dbo].[Site]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'ManpowerRequisition_raisedByUserId_fkey')
    ALTER TABLE [dbo].[ManpowerRequisition] ADD CONSTRAINT [ManpowerRequisition_raisedByUserId_fkey] FOREIGN KEY ([raisedByUserId]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

/* ------------------------------------------------------------ RecruitmentApproval */

IF OBJECT_ID('dbo.RecruitmentApproval', 'U') IS NULL
CREATE TABLE [dbo].[RecruitmentApproval] (
    [id] INT IDENTITY(1,1) NOT NULL,
    [entityType] NVARCHAR(30) NOT NULL,
    [entityId] INT NOT NULL,
    [round] INT NOT NULL CONSTRAINT [RecruitmentApproval_round_df] DEFAULT 1,
    [process] NVARCHAR(30) NOT NULL,
    [matrixId] INT NULL,
    [approvalLevel] INT NOT NULL,
    [sequence] INT NOT NULL CONSTRAINT [RecruitmentApproval_sequence_df] DEFAULT 0,
    [approverType] NVARCHAR(30) NOT NULL,
    [approverId] INT NULL,
    [mandatory] BIT NOT NULL CONSTRAINT [RecruitmentApproval_mandatory_df] DEFAULT 1,
    [escalationDays] INT NULL,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [RecruitmentApproval_status_df] DEFAULT 'Pending',
    [dueAt] DATETIME2 NULL,
    [decidedByUserId] INT NULL,
    [decidedAt] DATETIME2 NULL,
    [remarks] NVARCHAR(500) NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [RecruitmentApproval_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [RecruitmentApproval_pkey] PRIMARY KEY CLUSTERED ([id])
);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'RecruitmentApproval_entityType_entityId_idx' AND object_id = OBJECT_ID('dbo.RecruitmentApproval'))
    CREATE NONCLUSTERED INDEX [RecruitmentApproval_entityType_entityId_idx] ON [dbo].[RecruitmentApproval]([entityType], [entityId]);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'RecruitmentApproval_status_idx' AND object_id = OBJECT_ID('dbo.RecruitmentApproval'))
    CREATE NONCLUSTERED INDEX [RecruitmentApproval_status_idx] ON [dbo].[RecruitmentApproval]([status]);

/* ------------------------------------------------------------ JobPosting */

IF COL_LENGTH('dbo.JobPosting', 'requisitionId') IS NULL
    ALTER TABLE [dbo].[JobPosting] ADD [requisitionId] INT NULL;

IF COL_LENGTH('dbo.JobPosting', 'jobCode') IS NULL
    ALTER TABLE [dbo].[JobPosting] ADD [jobCode] NVARCHAR(30) NULL;

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'JobPosting_requisitionId_fkey')
    EXEC('ALTER TABLE [dbo].[JobPosting] ADD CONSTRAINT [JobPosting_requisitionId_fkey] FOREIGN KEY ([requisitionId]) REFERENCES [dbo].[ManpowerRequisition]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION');

/* ------------------------------------------------------------ InterviewEvaluationSummary */

IF COL_LENGTH('dbo.InterviewEvaluationSummary', 'computedResult') IS NULL
    ALTER TABLE [dbo].[InterviewEvaluationSummary] ADD [computedResult] NVARCHAR(20) NULL;

IF COL_LENGTH('dbo.InterviewEvaluationSummary', 'overrideStatus') IS NULL
    ALTER TABLE [dbo].[InterviewEvaluationSummary] ADD [overrideStatus] NVARCHAR(20) NULL;

IF COL_LENGTH('dbo.InterviewEvaluationSummary', 'overrideRemarks') IS NULL
    ALTER TABLE [dbo].[InterviewEvaluationSummary] ADD [overrideRemarks] NVARCHAR(MAX) NULL;

IF COL_LENGTH('dbo.InterviewEvaluationSummary', 'overrideRequestedByUserId') IS NULL
    ALTER TABLE [dbo].[InterviewEvaluationSummary] ADD [overrideRequestedByUserId] INT NULL;
