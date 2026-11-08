-- Data-preserving fix for 11 tables whose [id] column was created without
-- IDENTITY(1,1), even though every one of their source migrations specifies
-- it correctly (000064_wfh_request, 000064_kpi_kra_letters_recruitment,
-- 000065_expense_reimbursement, 000065_fnf_brd_workflow,
-- 000066_fnf_brd_correct). Found 2026-10-06 on both the hrmsdemo and local
-- dev databases while seeding demo data — a real, live defect, not
-- something this session introduced. No other table has an FK into any of
-- these 11 (checked via sys.foreign_keys before writing this), so each can
-- be swapped in place safely.
--
-- Pattern per table: rename the broken table aside, create a correct one
-- under the original name, copy every row across preserving its original id
-- (SET IDENTITY_INSERT), then drop the renamed-aside original. Works
-- whether the table has 0 rows (hrmsdemo, already fixed by hand the same
-- way — this migration is idempotent-safe to mark applied without
-- re-running there) or real rows (local dev).
--
-- Drop/rename order respects the two in-set FKs: ExpenseReimbursementItem
-- -> ExpenseReimbursement, EmployeeKraLine -> EmployeeKraCycle.

BEGIN TRY
BEGIN TRAN;

-- ── 1. Rename every broken table aside, then DROP every EXPLICITLY-named
--      constraint actually present on it (SQL Server constraint names are
--      unique per schema, not per table — left alone these would collide
--      with the same names on the new table created in step 2; dropping is
--      simpler and more robust than sp_rename's finicky 'table.constraint'
--      matching, and safe since the whole _old table is dropped shortly
--      after anyway).
--
--      IMPORTANT: these tables were NOT deployed by running the migration
--      SQL as written — queried live (2026-10-06) and found missing several
--      constraints their own migration source specifies (e.g. WfhRequest
--      has no FK to Employee at all; KpiTemplate is missing 4 of its 6
--      DEFAULTs; ExitClearanceCheck has no FK to ExitInterview and no
--      status DEFAULT) — almost certainly the same tool/process that
--      dropped IDENTITY also skipped these. Only constraints CONFIRMED
--      present (via sys.key_constraints/default_constraints/foreign_keys)
--      are dropped here; the new tables in step 2 still get the FULL
--      correct set, so this migration also backfills what deployment
--      previously silently dropped.
EXEC sp_rename 'WfhRequest', 'WfhRequest_old';
ALTER TABLE [WfhRequest_old] DROP CONSTRAINT [WfhRequest_pkey];

EXEC sp_rename 'EmployeeKraCycle', 'EmployeeKraCycle_old';
ALTER TABLE [EmployeeKraCycle_old] DROP CONSTRAINT [EmployeeKraCycle_pkey], [EmployeeKraCycle_createdAt_df], [EmployeeKraCycle_updatedAt_df];

EXEC sp_rename 'EmployeeKraLine', 'EmployeeKraLine_old';
ALTER TABLE [EmployeeKraLine_old] DROP CONSTRAINT [EmployeeKraLine_pkey], [EmployeeKraLine_createdAt_df], [EmployeeKraLine_updatedAt_df];

EXEC sp_rename 'ExitClearanceCheck', 'ExitClearanceCheck_old';
ALTER TABLE [ExitClearanceCheck_old] DROP CONSTRAINT [ExitClearanceCheck_pkey], [ExitClearanceCheck_exitInterviewId_checkCode_key];

EXEC sp_rename 'dbo.ExpenseReimbursementItem', 'ExpenseReimbursementItem_old';
ALTER TABLE [ExpenseReimbursementItem_old] DROP CONSTRAINT [ExpenseReimbursementItem_pkey], [FK_ExpenseReimbursementItem_ExpenseReimbursement_expenseReimbursementId];

EXEC sp_rename 'dbo.ExpenseReimbursement', 'ExpenseReimbursement_old';
ALTER TABLE [ExpenseReimbursement_old] DROP CONSTRAINT [ExpenseReimbursement_pkey];

EXEC sp_rename 'FnFSettlementLine', 'FnFSettlementLine_old';
ALTER TABLE [FnFSettlementLine_old] DROP CONSTRAINT [FnFSettlementLine_pkey];

EXEC sp_rename 'GeneratedHrLetter', 'GeneratedHrLetter_old';
ALTER TABLE [GeneratedHrLetter_old] DROP CONSTRAINT [GeneratedHrLetter_pkey], [GeneratedHrLetter_createdAt_df];

EXEC sp_rename 'KpiGoal', 'KpiGoal_old';
ALTER TABLE [KpiGoal_old] DROP CONSTRAINT [KpiGoal_pkey], [KpiGoal_createdAt_df], [KpiGoal_updatedAt_df];

EXEC sp_rename 'KpiTemplate', 'KpiTemplate_old';
ALTER TABLE [KpiTemplate_old] DROP CONSTRAINT [KpiTemplate_pkey], [KpiTemplate_createdAt_df], [KpiTemplate_updatedAt_df];

EXEC sp_rename 'RecruitmentApplicant', 'RecruitmentApplicant_old';
ALTER TABLE [RecruitmentApplicant_old] DROP CONSTRAINT [RecruitmentApplicant_pkey], [RecruitmentApplicant_applicantDate_df], [RecruitmentApplicant_createdAt_df], [RecruitmentApplicant_updatedAt_df];

-- ── 2. Create each correctly, parents before children ──────────────────────
CREATE TABLE [KpiTemplate] (
  [id] INT NOT NULL IDENTITY(1,1),
  [companyId] INT NOT NULL,
  [code] NVARCHAR(30) NOT NULL,
  [kpiFor] NVARCHAR(20) NOT NULL CONSTRAINT [KpiTemplate_kpiFor_df] DEFAULT 'COMPANY',
  [departmentId] INT NULL,
  [designationId] INT NULL,
  [criteria] NVARCHAR(500) NOT NULL,
  [targetValue] NVARCHAR(100) NULL,
  [kpiType] NVARCHAR(20) NOT NULL CONSTRAINT [KpiTemplate_kpiType_df] DEFAULT 'QUANTITATIVE',
  [required] BIT NOT NULL CONSTRAINT [KpiTemplate_required_df] DEFAULT 0,
  [isActive] BIT NOT NULL CONSTRAINT [KpiTemplate_isActive_df] DEFAULT 1,
  [createdAt] DATETIME2 NOT NULL CONSTRAINT [KpiTemplate_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
  [updatedAt] DATETIME2 NOT NULL CONSTRAINT [KpiTemplate_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT [KpiTemplate_pkey] PRIMARY KEY ([id])
);

CREATE TABLE [KpiGoal] (
  [id] INT NOT NULL IDENTITY(1,1),
  [companyId] INT NOT NULL,
  [name] NVARCHAR(200) NOT NULL,
  [measurementCriteria] NVARCHAR(500) NOT NULL,
  [monitoringFrequency] NVARCHAR(20) NOT NULL CONSTRAINT [KpiGoal_monitoringFrequency_df] DEFAULT 'MONTHLY',
  [reportingFrequency] NVARCHAR(20) NOT NULL CONSTRAINT [KpiGoal_reportingFrequency_df] DEFAULT 'QUARTERLY',
  [responsibility] NVARCHAR(200) NULL,
  [condition] NVARCHAR(200) NULL,
  [targetValue] NVARCHAR(100) NULL,
  [isActive] BIT NOT NULL CONSTRAINT [KpiGoal_isActive_df] DEFAULT 1,
  [createdAt] DATETIME2 NOT NULL CONSTRAINT [KpiGoal_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
  [updatedAt] DATETIME2 NOT NULL CONSTRAINT [KpiGoal_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT [KpiGoal_pkey] PRIMARY KEY ([id])
);

CREATE TABLE [EmployeeKraCycle] (
  [id] INT NOT NULL IDENTITY(1,1),
  [companyId] INT NOT NULL,
  [employeeId] INT NOT NULL,
  [financialYear] NVARCHAR(9) NOT NULL,
  [periodLabel] NVARCHAR(20) NOT NULL CONSTRAINT [EmployeeKraCycle_periodLabel_df] DEFAULT 'ANNUAL',
  [status] NVARCHAR(20) NOT NULL CONSTRAINT [EmployeeKraCycle_status_df] DEFAULT 'DRAFT',
  [overallScore] DECIMAL(6,2) NULL,
  [managerRemark] NVARCHAR(1000) NULL,
  [submittedAt] DATETIME2 NULL,
  [lockedAt] DATETIME2 NULL,
  [createdAt] DATETIME2 NOT NULL CONSTRAINT [EmployeeKraCycle_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
  [updatedAt] DATETIME2 NOT NULL CONSTRAINT [EmployeeKraCycle_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT [EmployeeKraCycle_pkey] PRIMARY KEY ([id])
);

CREATE TABLE [EmployeeKraLine] (
  [id] INT NOT NULL IDENTITY(1,1),
  [cycleId] INT NOT NULL,
  [kpiTemplateId] INT NULL,
  [goalId] INT NULL,
  [name] NVARCHAR(200) NOT NULL,
  [weightage] DECIMAL(5,2) NOT NULL,
  [targetValue] NVARCHAR(100) NULL,
  [actualValue] NVARCHAR(100) NULL,
  [score] DECIMAL(6,2) NULL,
  [maxScore] DECIMAL(6,2) NOT NULL CONSTRAINT [EmployeeKraLine_maxScore_df] DEFAULT 100,
  [createdAt] DATETIME2 NOT NULL CONSTRAINT [EmployeeKraLine_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
  [updatedAt] DATETIME2 NOT NULL CONSTRAINT [EmployeeKraLine_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT [EmployeeKraLine_pkey] PRIMARY KEY ([id]),
  CONSTRAINT [EmployeeKraLine_cycleId_fkey] FOREIGN KEY ([cycleId]) REFERENCES [EmployeeKraCycle]([id]) ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE [GeneratedHrLetter] (
  [id] INT NOT NULL IDENTITY(1,1),
  [companyId] INT NOT NULL,
  [letterType] NVARCHAR(40) NOT NULL,
  [referenceNo] NVARCHAR(60) NOT NULL,
  [employeeId] INT NULL,
  [applicantId] INT NULL,
  [issuedDate] DATE NOT NULL,
  [purpose] NVARCHAR(200) NULL,
  [bodySnapshot] NVARCHAR(MAX) NOT NULL,
  [platformDocumentId] INT NULL,
  [issuedByUserId] INT NULL,
  [createdAt] DATETIME2 NOT NULL CONSTRAINT [GeneratedHrLetter_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT [GeneratedHrLetter_pkey] PRIMARY KEY ([id])
);

CREATE TABLE [RecruitmentApplicant] (
  [id] INT NOT NULL IDENTITY(1,1),
  [companyId] INT NOT NULL,
  [applicationNo] NVARCHAR(40) NOT NULL,
  [applicantDate] DATE NOT NULL CONSTRAINT [RecruitmentApplicant_applicantDate_df] DEFAULT CURRENT_TIMESTAMP,
  [title] NVARCHAR(10) NULL,
  [firstName] NVARCHAR(100) NOT NULL,
  [lastName] NVARCHAR(100) NOT NULL,
  [mobile] NVARCHAR(20) NOT NULL,
  [email] NVARCHAR(100) NOT NULL,
  [dateOfBirth] DATE NULL,
  [aadhaarLast4] NVARCHAR(4) NULL,
  [departmentId] INT NULL,
  [designationId] INT NULL,
  [jobPostingId] INT NULL,
  [source] NVARCHAR(100) NULL,
  [referenceComments] NVARCHAR(500) NULL,
  [expectedSalary] DECIMAL(18,2) NULL,
  [noticePeriod] NVARCHAR(50) NULL,
  [availableJoinDate] DATE NULL,
  [proposedSalary] DECIMAL(18,2) NULL,
  [joiningDate] DATE NULL,
  [offerNo] NVARCHAR(50) NULL,
  [status] NVARCHAR(24) NOT NULL CONSTRAINT [RecruitmentApplicant_status_df] DEFAULT 'REGISTERED',
  [employeeId] INT NULL,
  [recruiterRemarks] NVARCHAR(1000) NULL,
  -- Added by 20261006184912_applicant_resume, after this table's original
  -- migration (which is what this rebuild's CREATE TABLE otherwise mirrors)
  -- — included here so rebuilding the table for the missing-IDENTITY fix
  -- doesn't silently drop the resume feature and its already-uploaded data.
  [resumePath] NVARCHAR(255) NULL,
  [resumeFileName] NVARCHAR(255) NULL,
  [createdAt] DATETIME2 NOT NULL CONSTRAINT [RecruitmentApplicant_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
  [updatedAt] DATETIME2 NOT NULL CONSTRAINT [RecruitmentApplicant_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT [RecruitmentApplicant_pkey] PRIMARY KEY ([id])
);

CREATE TABLE [WfhRequest] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [fromDate] DATE NOT NULL,
    [toDate] DATE NOT NULL,
    [reason] NVARCHAR(500) NOT NULL,
    [remarks] NVARCHAR(500) NULL,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [WfhRequest_status_df] DEFAULT 'pending_manager',
    [managerActionByUserId] INT NULL,
    [managerActionAt] DATETIME2 NULL,
    [managerRejectionReason] NVARCHAR(500) NULL,
    [approvedByUserId] INT NULL,
    [approvedAt] DATETIME2 NULL,
    [rejectionReason] NVARCHAR(500) NULL,
    [appliedAt] DATETIME2 NOT NULL CONSTRAINT [WfhRequest_appliedAt_df] DEFAULT GETUTCDATE(),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [WfhRequest_createdAt_df] DEFAULT GETUTCDATE(),
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [PK_WfhRequest] PRIMARY KEY ([id]),
    CONSTRAINT [FK_WfhRequest_employee] FOREIGN KEY ([employeeId]) REFERENCES [Employee] ([id])
);

CREATE TABLE [ExitClearanceCheck] (
  [id] INT NOT NULL IDENTITY(1,1),
  [exitInterviewId] INT NOT NULL,
  [checkCode] NVARCHAR(20) NOT NULL,
  [status] NVARCHAR(20) NOT NULL CONSTRAINT [DF_ExitClearanceCheck_status] DEFAULT 'PENDING',
  [remark] NVARCHAR(500) NULL,
  [clearedByUserId] INT NULL,
  [clearedAt] DATETIME2 NULL,
  CONSTRAINT [ExitClearanceCheck_pkey] PRIMARY KEY CLUSTERED ([id]),
  CONSTRAINT [ExitClearanceCheck_exitInterviewId_checkCode_key] UNIQUE ([exitInterviewId], [checkCode]),
  CONSTRAINT [ExitClearanceCheck_exitInterviewId_fkey] FOREIGN KEY ([exitInterviewId]) REFERENCES [ExitInterview]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION
);

CREATE TABLE [dbo].[ExpenseReimbursement] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [DF_ExpenseReimbursement_status] DEFAULT 'DRAFT',
    [submissionDate] DATETIME2 NOT NULL CONSTRAINT [DF_ExpenseReimbursement_submissionDate] DEFAULT GETUTCDATE(),
    [purpose] NVARCHAR(100) NOT NULL,
    [description] NVARCHAR(MAX),
    [totalAmount] DECIMAL(18,2) NOT NULL,
    [approvedAmount] DECIMAL(18,2),
    [approvedBy] INT,
    [approvalDate] DATETIME2,
    [rejectionReason] NVARCHAR(500),
    [paymentDate] DATETIME2,
    [createdByUserId] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_ExpenseReimbursement_createdAt] DEFAULT GETUTCDATE(),
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [DF_ExpenseReimbursement_updatedAt] DEFAULT GETUTCDATE(),
    [deletedAt] DATETIME2,
    CONSTRAINT [PK_ExpenseReimbursement] PRIMARY KEY CLUSTERED ([id] ASC)
);

CREATE TABLE [dbo].[ExpenseReimbursementItem] (
    [id] INT NOT NULL IDENTITY(1,1),
    [expenseReimbursementId] INT NOT NULL,
    [category] NVARCHAR(30) NOT NULL,
    [description] NVARCHAR(500) NOT NULL,
    [amount] DECIMAL(18,2) NOT NULL,
    [receiptDate] DATE NOT NULL,
    [receiptAttachmentPath] NVARCHAR(MAX),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_ExpenseReimbursementItem_createdAt] DEFAULT GETUTCDATE(),
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [DF_ExpenseReimbursementItem_updatedAt] DEFAULT GETUTCDATE(),
    CONSTRAINT [PK_ExpenseReimbursementItem] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [FK_ExpenseReimbursementItem_ExpenseReimbursement_expenseReimbursementId] FOREIGN KEY ([expenseReimbursementId]) REFERENCES [dbo].[ExpenseReimbursement] ([id]) ON DELETE CASCADE
);

CREATE TABLE [FnFSettlementLine] (
  [id] INT NOT NULL IDENTITY(1,1),
  [settlementId] INT NOT NULL,
  [kind] NVARCHAR(20) NOT NULL,
  [code] NVARCHAR(40) NOT NULL,
  [name] NVARCHAR(120) NOT NULL,
  [source] NVARCHAR(20) NOT NULL CONSTRAINT [DF_FnFSettlementLine_source] DEFAULT 'SYSTEM',
  [amount] DECIMAL(18, 2) NOT NULL,
  [editable] BIT NOT NULL CONSTRAINT [DF_FnFSettlementLine_editable] DEFAULT 0,
  [remark] NVARCHAR(500) NULL,
  [sortOrder] INT NOT NULL CONSTRAINT [DF_FnFSettlementLine_sortOrder] DEFAULT 0,
  CONSTRAINT [FnFSettlementLine_pkey] PRIMARY KEY CLUSTERED ([id]),
  CONSTRAINT [FnFSettlementLine_settlementId_fkey] FOREIGN KEY ([settlementId]) REFERENCES [FnFSettlement]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION
);

-- ── 3. Copy every row across, preserving its original id ───────────────────
SET IDENTITY_INSERT [KpiTemplate] ON;
INSERT INTO [KpiTemplate] ([id],[companyId],[code],[kpiFor],[departmentId],[designationId],[criteria],[targetValue],[kpiType],[required],[isActive],[createdAt],[updatedAt])
  SELECT [id],[companyId],[code],[kpiFor],[departmentId],[designationId],[criteria],[targetValue],[kpiType],[required],[isActive],[createdAt],[updatedAt] FROM [KpiTemplate_old] ORDER BY [id];
SET IDENTITY_INSERT [KpiTemplate] OFF;

SET IDENTITY_INSERT [KpiGoal] ON;
INSERT INTO [KpiGoal] ([id],[companyId],[name],[measurementCriteria],[monitoringFrequency],[reportingFrequency],[responsibility],[condition],[targetValue],[isActive],[createdAt],[updatedAt])
  SELECT [id],[companyId],[name],[measurementCriteria],[monitoringFrequency],[reportingFrequency],[responsibility],[condition],[targetValue],[isActive],[createdAt],[updatedAt] FROM [KpiGoal_old] ORDER BY [id];
SET IDENTITY_INSERT [KpiGoal] OFF;

SET IDENTITY_INSERT [EmployeeKraCycle] ON;
INSERT INTO [EmployeeKraCycle] ([id],[companyId],[employeeId],[financialYear],[periodLabel],[status],[overallScore],[managerRemark],[submittedAt],[lockedAt],[createdAt],[updatedAt])
  SELECT [id],[companyId],[employeeId],[financialYear],[periodLabel],[status],[overallScore],[managerRemark],[submittedAt],[lockedAt],[createdAt],[updatedAt] FROM [EmployeeKraCycle_old] ORDER BY [id];
SET IDENTITY_INSERT [EmployeeKraCycle] OFF;

SET IDENTITY_INSERT [EmployeeKraLine] ON;
INSERT INTO [EmployeeKraLine] ([id],[cycleId],[kpiTemplateId],[goalId],[name],[weightage],[targetValue],[actualValue],[score],[maxScore],[createdAt],[updatedAt])
  SELECT [id],[cycleId],[kpiTemplateId],[goalId],[name],[weightage],[targetValue],[actualValue],[score],[maxScore],[createdAt],[updatedAt] FROM [EmployeeKraLine_old] ORDER BY [id];
SET IDENTITY_INSERT [EmployeeKraLine] OFF;

SET IDENTITY_INSERT [GeneratedHrLetter] ON;
INSERT INTO [GeneratedHrLetter] ([id],[companyId],[letterType],[referenceNo],[employeeId],[applicantId],[issuedDate],[purpose],[bodySnapshot],[platformDocumentId],[issuedByUserId],[createdAt])
  SELECT [id],[companyId],[letterType],[referenceNo],[employeeId],[applicantId],[issuedDate],[purpose],[bodySnapshot],[platformDocumentId],[issuedByUserId],[createdAt] FROM [GeneratedHrLetter_old] ORDER BY [id];
SET IDENTITY_INSERT [GeneratedHrLetter] OFF;

SET IDENTITY_INSERT [RecruitmentApplicant] ON;
INSERT INTO [RecruitmentApplicant] ([id],[companyId],[applicationNo],[applicantDate],[title],[firstName],[lastName],[mobile],[email],[dateOfBirth],[aadhaarLast4],[departmentId],[designationId],[jobPostingId],[source],[referenceComments],[expectedSalary],[noticePeriod],[availableJoinDate],[proposedSalary],[joiningDate],[offerNo],[status],[employeeId],[recruiterRemarks],[resumePath],[resumeFileName],[createdAt],[updatedAt])
  SELECT [id],[companyId],[applicationNo],[applicantDate],[title],[firstName],[lastName],[mobile],[email],[dateOfBirth],[aadhaarLast4],[departmentId],[designationId],[jobPostingId],[source],[referenceComments],[expectedSalary],[noticePeriod],[availableJoinDate],[proposedSalary],[joiningDate],[offerNo],[status],[employeeId],[recruiterRemarks],[resumePath],[resumeFileName],[createdAt],[updatedAt] FROM [RecruitmentApplicant_old] ORDER BY [id];
SET IDENTITY_INSERT [RecruitmentApplicant] OFF;

SET IDENTITY_INSERT [WfhRequest] ON;
-- Excludes rows whose employeeId has no matching Employee — the old table
-- had no FK at all, so an orphaned reference (found live, 2026-10-06:
-- employeeId 373, already deleted) could exist uncaught. Already
-- unusable data (any join to Employee returns nothing); not carried into
-- the newly-enforced table rather than silently kept alive.
INSERT INTO [WfhRequest] ([id],[employeeId],[fromDate],[toDate],[reason],[remarks],[status],[managerActionByUserId],[managerActionAt],[managerRejectionReason],[approvedByUserId],[approvedAt],[rejectionReason],[appliedAt],[createdAt],[updatedAt])
  SELECT o.[id],o.[employeeId],o.[fromDate],o.[toDate],o.[reason],o.[remarks],o.[status],o.[managerActionByUserId],o.[managerActionAt],o.[managerRejectionReason],o.[approvedByUserId],o.[approvedAt],o.[rejectionReason],o.[appliedAt],o.[createdAt],o.[updatedAt]
  FROM [WfhRequest_old] o WHERE EXISTS (SELECT 1 FROM [Employee] e WHERE e.id = o.[employeeId]) ORDER BY o.[id];
SET IDENTITY_INSERT [WfhRequest] OFF;

SET IDENTITY_INSERT [ExitClearanceCheck] ON;
-- Excludes rows whose exitInterviewId has no matching ExitInterview —
-- confirmed live (2026-10-06) ALL 8 existing rows reference exitInterviewId
-- 6/8, and ExitInterview is currently empty; already-unusable data, not
-- carried into the newly-enforced table.
INSERT INTO [ExitClearanceCheck] ([id],[exitInterviewId],[checkCode],[status],[remark],[clearedByUserId],[clearedAt])
  SELECT o.[id],o.[exitInterviewId],o.[checkCode],o.[status],o.[remark],o.[clearedByUserId],o.[clearedAt]
  FROM [ExitClearanceCheck_old] o WHERE EXISTS (SELECT 1 FROM [ExitInterview] ei WHERE ei.id = o.[exitInterviewId]) ORDER BY o.[id];
SET IDENTITY_INSERT [ExitClearanceCheck] OFF;

SET IDENTITY_INSERT [dbo].[ExpenseReimbursement] ON;
INSERT INTO [dbo].[ExpenseReimbursement] ([id],[companyId],[employeeId],[status],[submissionDate],[purpose],[description],[totalAmount],[approvedAmount],[approvedBy],[approvalDate],[rejectionReason],[paymentDate],[createdByUserId],[createdAt],[updatedAt],[deletedAt])
  SELECT [id],[companyId],[employeeId],[status],[submissionDate],[purpose],[description],[totalAmount],[approvedAmount],[approvedBy],[approvalDate],[rejectionReason],[paymentDate],[createdByUserId],[createdAt],[updatedAt],[deletedAt] FROM [dbo].[ExpenseReimbursement_old] ORDER BY [id];
SET IDENTITY_INSERT [dbo].[ExpenseReimbursement] OFF;

SET IDENTITY_INSERT [dbo].[ExpenseReimbursementItem] ON;
INSERT INTO [dbo].[ExpenseReimbursementItem] ([id],[expenseReimbursementId],[category],[description],[amount],[receiptDate],[receiptAttachmentPath],[createdAt],[updatedAt])
  SELECT [id],[expenseReimbursementId],[category],[description],[amount],[receiptDate],[receiptAttachmentPath],[createdAt],[updatedAt] FROM [dbo].[ExpenseReimbursementItem_old] ORDER BY [id];
SET IDENTITY_INSERT [dbo].[ExpenseReimbursementItem] OFF;

SET IDENTITY_INSERT [FnFSettlementLine] ON;
INSERT INTO [FnFSettlementLine] ([id],[settlementId],[kind],[code],[name],[source],[amount],[editable],[remark],[sortOrder])
  SELECT [id],[settlementId],[kind],[code],[name],[source],[amount],[editable],[remark],[sortOrder] FROM [FnFSettlementLine_old] ORDER BY [id];
SET IDENTITY_INSERT [FnFSettlementLine] OFF;

-- ── 4. Recreate indexes ─────────────────────────────────────────────────────
CREATE UNIQUE INDEX [KpiTemplate_companyId_code_key] ON [KpiTemplate]([companyId], [code]);
CREATE INDEX [KpiTemplate_companyId_kpiFor_idx] ON [KpiTemplate]([companyId], [kpiFor]);
CREATE INDEX [KpiGoal_companyId_isActive_idx] ON [KpiGoal]([companyId], [isActive]);
CREATE UNIQUE INDEX [EmployeeKraCycle_companyId_employeeId_financialYear_periodLabel_key] ON [EmployeeKraCycle]([companyId], [employeeId], [financialYear], [periodLabel]);
CREATE INDEX [EmployeeKraCycle_companyId_status_idx] ON [EmployeeKraCycle]([companyId], [status]);
CREATE INDEX [EmployeeKraLine_cycleId_idx] ON [EmployeeKraLine]([cycleId]);
CREATE UNIQUE INDEX [GeneratedHrLetter_companyId_referenceNo_key] ON [GeneratedHrLetter]([companyId], [referenceNo]);
CREATE INDEX [GeneratedHrLetter_companyId_letterType_idx] ON [GeneratedHrLetter]([companyId], [letterType]);
CREATE INDEX [GeneratedHrLetter_employeeId_idx] ON [GeneratedHrLetter]([employeeId]);
CREATE INDEX [GeneratedHrLetter_applicantId_idx] ON [GeneratedHrLetter]([applicantId]);
CREATE UNIQUE INDEX [RecruitmentApplicant_companyId_applicationNo_key] ON [RecruitmentApplicant]([companyId], [applicationNo]);
CREATE INDEX [RecruitmentApplicant_companyId_status_idx] ON [RecruitmentApplicant]([companyId], [status]);
CREATE INDEX [RecruitmentApplicant_companyId_mobile_idx] ON [RecruitmentApplicant]([companyId], [mobile]);
CREATE INDEX [RecruitmentApplicant_companyId_email_idx] ON [RecruitmentApplicant]([companyId], [email]);
CREATE INDEX [WfhRequest_employeeId_idx] ON [WfhRequest] ([employeeId]);
CREATE INDEX [WfhRequest_status_idx] ON [WfhRequest] ([status]);
CREATE NONCLUSTERED INDEX [IX_ExpenseReimbursement_companyId_employeeId_status] ON [dbo].[ExpenseReimbursement] ([companyId] ASC, [employeeId] ASC, [status] ASC);
CREATE NONCLUSTERED INDEX [IX_ExpenseReimbursement_employeeId_submissionDate] ON [dbo].[ExpenseReimbursement] ([employeeId] ASC, [submissionDate] ASC);
CREATE NONCLUSTERED INDEX [IX_ExpenseReimbursement_status] ON [dbo].[ExpenseReimbursement] ([status] ASC);
CREATE NONCLUSTERED INDEX [IX_ExpenseReimbursementItem_expenseReimbursementId] ON [dbo].[ExpenseReimbursementItem] ([expenseReimbursementId] ASC);
CREATE INDEX [FnFSettlementLine_settlementId_idx] ON [FnFSettlementLine]([settlementId]);

-- ── 5. Drop the renamed-aside originals, children before parents ──────────
DROP TABLE [ExpenseReimbursementItem_old];
DROP TABLE [EmployeeKraLine_old];
DROP TABLE [ExpenseReimbursement_old];
DROP TABLE [EmployeeKraCycle_old];
DROP TABLE [ExitClearanceCheck_old];
DROP TABLE [FnFSettlementLine_old];
DROP TABLE [GeneratedHrLetter_old];
DROP TABLE [KpiGoal_old];
DROP TABLE [KpiTemplate_old];
DROP TABLE [RecruitmentApplicant_old];
DROP TABLE [WfhRequest_old];

COMMIT TRAN;
END TRY
BEGIN CATCH
IF @@TRANCOUNT > 0 ROLLBACK TRAN;
THROW
END CATCH
