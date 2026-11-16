-- Recruitment: automatic job openings, headcount extension, per-applicant salary
-- negotiation (docs/RECRUITMENT_AUTO_OPENINGS_PLAN_2026-11-13.md, Batch 1).
-- Additive only: new nullable / defaulted columns and new tables. Every statement
-- checks first, so running it twice is harmless.
-- Apply with: node scripts/apply-migration.mjs 20261114100000_recruitment_auto_openings [--apply]

SET XACT_ABORT ON;
BEGIN TRAN;

-- JobPosting: sub-department, source, replacement link, salary, publish time
IF COL_LENGTH(N'dbo.JobPosting', N'subDepartmentId') IS NULL ALTER TABLE [dbo].[JobPosting] ADD [subDepartmentId] INT NULL;
IF COL_LENGTH(N'dbo.JobPosting', N'source') IS NULL ALTER TABLE [dbo].[JobPosting] ADD [source] NVARCHAR(20) NOT NULL CONSTRAINT [JobPosting_source_df] DEFAULT 'Manual';
IF COL_LENGTH(N'dbo.JobPosting', N'replacementForEmployeeId') IS NULL ALTER TABLE [dbo].[JobPosting] ADD [replacementForEmployeeId] INT NULL;
IF COL_LENGTH(N'dbo.JobPosting', N'monthlyGross') IS NULL ALTER TABLE [dbo].[JobPosting] ADD [monthlyGross] DECIMAL(18,2) NULL;
IF COL_LENGTH(N'dbo.JobPosting', N'annualCtc') IS NULL ALTER TABLE [dbo].[JobPosting] ADD [annualCtc] DECIMAL(18,2) NULL;
IF COL_LENGTH(N'dbo.JobPosting', N'publishedAt') IS NULL ALTER TABLE [dbo].[JobPosting] ADD [publishedAt] DATETIME2 NULL;
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'JobPosting_subDepartmentId_fkey') ALTER TABLE [dbo].[JobPosting] ADD CONSTRAINT [JobPosting_subDepartmentId_fkey] FOREIGN KEY ([subDepartmentId]) REFERENCES [dbo].[SubDepartment]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'JobPosting_subDepartmentId_idx' AND object_id = OBJECT_ID(N'dbo.JobPosting')) CREATE NONCLUSTERED INDEX [JobPosting_subDepartmentId_idx] ON [dbo].[JobPosting]([subDepartmentId]);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'JobPosting_replacementForEmployeeId_idx' AND object_id = OBJECT_ID(N'dbo.JobPosting')) CREATE NONCLUSTERED INDEX [JobPosting_replacementForEmployeeId_idx] ON [dbo].[JobPosting]([replacementForEmployeeId]);

-- JobPostingSalaryComponent: the opening's salary breakdown
IF OBJECT_ID(N'dbo.JobPostingSalaryComponent', N'U') IS NULL CREATE TABLE [dbo].[JobPostingSalaryComponent] ([id] INT NOT NULL IDENTITY(1,1), [jobPostingId] INT NOT NULL, [salaryComponentId] INT NOT NULL, [amount] DECIMAL(18,2) NOT NULL, CONSTRAINT [JobPostingSalaryComponent_pkey] PRIMARY KEY CLUSTERED ([id]), CONSTRAINT [JobPostingSalaryComponent_jobPostingId_salaryComponentId_key] UNIQUE NONCLUSTERED ([jobPostingId], [salaryComponentId]));
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'JobPostingSalaryComponent_jobPostingId_fkey') ALTER TABLE [dbo].[JobPostingSalaryComponent] ADD CONSTRAINT [JobPostingSalaryComponent_jobPostingId_fkey] FOREIGN KEY ([jobPostingId]) REFERENCES [dbo].[JobPosting]([id]) ON DELETE CASCADE ON UPDATE CASCADE;
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'JobPostingSalaryComponent_salaryComponentId_fkey') ALTER TABLE [dbo].[JobPostingSalaryComponent] ADD CONSTRAINT [JobPostingSalaryComponent_salaryComponentId_fkey] FOREIGN KEY ([salaryComponentId]) REFERENCES [dbo].[SalaryComponent]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- CandidateSalaryDraft + components: each applicant's own draft salary
IF OBJECT_ID(N'dbo.CandidateSalaryDraft', N'U') IS NULL CREATE TABLE [dbo].[CandidateSalaryDraft] ([id] INT NOT NULL IDENTITY(1,1), [candidateId] INT NOT NULL, [jobPostingId] INT NULL, [monthlyGross] DECIMAL(18,2) NOT NULL, [employerPf] DECIMAL(18,2) NOT NULL CONSTRAINT [CandidateSalaryDraft_employerPf_df] DEFAULT 0, [employerEsi] DECIMAL(18,2) NOT NULL CONSTRAINT [CandidateSalaryDraft_employerEsi_df] DEFAULT 0, [monthlyCtc] DECIMAL(18,2) NOT NULL, [annualCtc] DECIMAL(18,2) NOT NULL, [lockedAt] DATETIME2 NULL, [employeeId] INT NULL, [createdAt] DATETIME2 NOT NULL CONSTRAINT [CandidateSalaryDraft_createdAt_df] DEFAULT CURRENT_TIMESTAMP, [updatedAt] DATETIME2 NOT NULL, CONSTRAINT [CandidateSalaryDraft_pkey] PRIMARY KEY CLUSTERED ([id]), CONSTRAINT [CandidateSalaryDraft_candidateId_key] UNIQUE NONCLUSTERED ([candidateId]));
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'CandidateSalaryDraft_candidateId_fkey') ALTER TABLE [dbo].[CandidateSalaryDraft] ADD CONSTRAINT [CandidateSalaryDraft_candidateId_fkey] FOREIGN KEY ([candidateId]) REFERENCES [dbo].[Candidate]([id]) ON DELETE CASCADE ON UPDATE CASCADE;
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'CandidateSalaryDraft_jobPostingId_idx' AND object_id = OBJECT_ID(N'dbo.CandidateSalaryDraft')) CREATE NONCLUSTERED INDEX [CandidateSalaryDraft_jobPostingId_idx] ON [dbo].[CandidateSalaryDraft]([jobPostingId]);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'CandidateSalaryDraft_employeeId_idx' AND object_id = OBJECT_ID(N'dbo.CandidateSalaryDraft')) CREATE NONCLUSTERED INDEX [CandidateSalaryDraft_employeeId_idx] ON [dbo].[CandidateSalaryDraft]([employeeId]);

IF OBJECT_ID(N'dbo.CandidateSalaryDraftComponent', N'U') IS NULL CREATE TABLE [dbo].[CandidateSalaryDraftComponent] ([id] INT NOT NULL IDENTITY(1,1), [draftId] INT NOT NULL, [salaryComponentId] INT NOT NULL, [amount] DECIMAL(18,2) NOT NULL, CONSTRAINT [CandidateSalaryDraftComponent_pkey] PRIMARY KEY CLUSTERED ([id]), CONSTRAINT [CandidateSalaryDraftComponent_draftId_salaryComponentId_key] UNIQUE NONCLUSTERED ([draftId], [salaryComponentId]));
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'CandidateSalaryDraftComponent_draftId_fkey') ALTER TABLE [dbo].[CandidateSalaryDraftComponent] ADD CONSTRAINT [CandidateSalaryDraftComponent_draftId_fkey] FOREIGN KEY ([draftId]) REFERENCES [dbo].[CandidateSalaryDraft]([id]) ON DELETE CASCADE ON UPDATE CASCADE;
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'CandidateSalaryDraftComponent_salaryComponentId_fkey') ALTER TABLE [dbo].[CandidateSalaryDraftComponent] ADD CONSTRAINT [CandidateSalaryDraftComponent_salaryComponentId_fkey] FOREIGN KEY ([salaryComponentId]) REFERENCES [dbo].[SalaryComponent]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- SalaryNegotiationLog: every draft salary change
IF OBJECT_ID(N'dbo.SalaryNegotiationLog', N'U') IS NULL CREATE TABLE [dbo].[SalaryNegotiationLog] ([id] INT NOT NULL IDENTITY(1,1), [candidateId] INT NOT NULL, [employeeId] INT NULL, [jobPostingId] INT NULL, [stage] NVARCHAR(100) NOT NULL, [interviewLevelId] INT NULL, [offerLetterId] INT NULL, [action] NVARCHAR(20) NOT NULL, [salaryComponentId] INT NULL, [grossBefore] DECIMAL(18,2) NULL, [grossAfter] DECIMAL(18,2) NOT NULL, [annualCtcBefore] DECIMAL(18,2) NULL, [annualCtcAfter] DECIMAL(18,2) NOT NULL, [beforeJson] NVARCHAR(max) NULL, [afterJson] NVARCHAR(max) NOT NULL, [remarks] NVARCHAR(500) NULL, [changedByUserId] INT NULL, [createdAt] DATETIME2 NOT NULL CONSTRAINT [SalaryNegotiationLog_createdAt_df] DEFAULT CURRENT_TIMESTAMP, CONSTRAINT [SalaryNegotiationLog_pkey] PRIMARY KEY CLUSTERED ([id]));
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'SalaryNegotiationLog_candidateId_fkey') ALTER TABLE [dbo].[SalaryNegotiationLog] ADD CONSTRAINT [SalaryNegotiationLog_candidateId_fkey] FOREIGN KEY ([candidateId]) REFERENCES [dbo].[Candidate]([id]) ON DELETE CASCADE ON UPDATE CASCADE;
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'SalaryNegotiationLog_candidateId_idx' AND object_id = OBJECT_ID(N'dbo.SalaryNegotiationLog')) CREATE NONCLUSTERED INDEX [SalaryNegotiationLog_candidateId_idx] ON [dbo].[SalaryNegotiationLog]([candidateId]);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'SalaryNegotiationLog_employeeId_idx' AND object_id = OBJECT_ID(N'dbo.SalaryNegotiationLog')) CREATE NONCLUSTERED INDEX [SalaryNegotiationLog_employeeId_idx] ON [dbo].[SalaryNegotiationLog]([employeeId]);

-- HeadcountExtensionRequest: RECRUIT_HEADCOUNT approval flow
IF OBJECT_ID(N'dbo.HeadcountExtensionRequest', N'U') IS NULL CREATE TABLE [dbo].[HeadcountExtensionRequest] ([id] INT NOT NULL IDENTITY(1,1), [companyId] INT NOT NULL, [departmentId] INT NOT NULL, [subDepartmentId] INT NOT NULL, [currentHeadcount] INT NULL, [extendBy] INT NOT NULL, [reason] NVARCHAR(500) NULL, [status] NVARCHAR(20) NOT NULL CONSTRAINT [HeadcountExtensionRequest_status_df] DEFAULT 'pending_hr', [approvalStage] INT NULL, [history] NVARCHAR(max) NULL, [jobPostingId] INT NULL, [requestedByUserId] INT NULL, [requesterEmployeeId] INT NULL, [decidedByUserId] INT NULL, [decidedAt] DATETIME2 NULL, [rejectReason] NVARCHAR(500) NULL, [createdAt] DATETIME2 NOT NULL CONSTRAINT [HeadcountExtensionRequest_createdAt_df] DEFAULT CURRENT_TIMESTAMP, [updatedAt] DATETIME2 NOT NULL, CONSTRAINT [HeadcountExtensionRequest_pkey] PRIMARY KEY CLUSTERED ([id]));
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'HeadcountExtensionRequest_subDepartmentId_fkey') ALTER TABLE [dbo].[HeadcountExtensionRequest] ADD CONSTRAINT [HeadcountExtensionRequest_subDepartmentId_fkey] FOREIGN KEY ([subDepartmentId]) REFERENCES [dbo].[SubDepartment]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'HeadcountExtensionRequest_companyId_status_idx' AND object_id = OBJECT_ID(N'dbo.HeadcountExtensionRequest')) CREATE NONCLUSTERED INDEX [HeadcountExtensionRequest_companyId_status_idx] ON [dbo].[HeadcountExtensionRequest]([companyId], [status]);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'HeadcountExtensionRequest_subDepartmentId_idx' AND object_id = OBJECT_ID(N'dbo.HeadcountExtensionRequest')) CREATE NONCLUSTERED INDEX [HeadcountExtensionRequest_subDepartmentId_idx] ON [dbo].[HeadcountExtensionRequest]([subDepartmentId]);

-- HeadcountChangeLog: every sanctioned-headcount change
IF OBJECT_ID(N'dbo.HeadcountChangeLog', N'U') IS NULL CREATE TABLE [dbo].[HeadcountChangeLog] ([id] INT NOT NULL IDENTITY(1,1), [companyId] INT NULL, [departmentId] INT NOT NULL, [subDepartmentId] INT NULL, [oldValue] INT NULL, [newValue] INT NULL, [reason] NVARCHAR(500) NULL, [source] NVARCHAR(30) NOT NULL, [requestId] INT NULL, [changedByUserId] INT NULL, [createdAt] DATETIME2 NOT NULL CONSTRAINT [HeadcountChangeLog_createdAt_df] DEFAULT CURRENT_TIMESTAMP, CONSTRAINT [HeadcountChangeLog_pkey] PRIMARY KEY CLUSTERED ([id]));
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'HeadcountChangeLog_departmentId_idx' AND object_id = OBJECT_ID(N'dbo.HeadcountChangeLog')) CREATE NONCLUSTERED INDEX [HeadcountChangeLog_departmentId_idx] ON [dbo].[HeadcountChangeLog]([departmentId]);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'HeadcountChangeLog_subDepartmentId_idx' AND object_id = OBJECT_ID(N'dbo.HeadcountChangeLog')) CREATE NONCLUSTERED INDEX [HeadcountChangeLog_subDepartmentId_idx] ON [dbo].[HeadcountChangeLog]([subDepartmentId]);

-- InterviewProcessLevel: salary negotiation allowed on this round of the process
IF COL_LENGTH(N'dbo.InterviewProcessLevel', N'salaryNegotiationAllowed') IS NULL ALTER TABLE [dbo].[InterviewProcessLevel] ADD [salaryNegotiationAllowed] BIT NOT NULL CONSTRAINT [InterviewProcessLevel_salaryNegotiationAllowed_df] DEFAULT 0;

-- OfferLetter: re-offer versions
IF COL_LENGTH(N'dbo.OfferLetter', N'version') IS NULL ALTER TABLE [dbo].[OfferLetter] ADD [version] INT NOT NULL CONSTRAINT [OfferLetter_version_df] DEFAULT 1;
IF COL_LENGTH(N'dbo.OfferLetter', N'supersedesId') IS NULL ALTER TABLE [dbo].[OfferLetter] ADD [supersedesId] INT NULL;

COMMIT TRAN;
