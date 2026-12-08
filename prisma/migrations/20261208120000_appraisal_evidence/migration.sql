-- 20261208120000_appraisal_evidence
--
-- Appraisal evidence, Phase 1: the Attendance & Conduct and 360 score parts
-- (weights on the cycle, snapshot + part scores on the goal set) and the
-- DisciplineIncident register, and the 360 feedback requests/answers.
-- Additive and idempotent.
--
-- Apply with: node scripts/apply-migration.mjs 20261208120000_appraisal_evidence --apply

IF COL_LENGTH('dbo.PerformanceCycle', 'attendanceWeightPct') IS NULL
    ALTER TABLE [dbo].[PerformanceCycle] ADD [attendanceWeightPct] DECIMAL(5,2) NOT NULL CONSTRAINT [PerformanceCycle_attendanceWeightPct_df] DEFAULT 0;
IF COL_LENGTH('dbo.PerformanceCycle', 'feedbackWeightPct') IS NULL
    ALTER TABLE [dbo].[PerformanceCycle] ADD [feedbackWeightPct] DECIMAL(5,2) NOT NULL CONSTRAINT [PerformanceCycle_feedbackWeightPct_df] DEFAULT 0;
IF COL_LENGTH('dbo.PerformanceCycle', 'attendanceRuleJson') IS NULL
    ALTER TABLE [dbo].[PerformanceCycle] ADD [attendanceRuleJson] NVARCHAR(MAX) NULL;
IF COL_LENGTH('dbo.PerformanceCycle', 'feedbackMinResponses') IS NULL
    ALTER TABLE [dbo].[PerformanceCycle] ADD [feedbackMinResponses] INT NOT NULL CONSTRAINT [PerformanceCycle_feedbackMinResponses_df] DEFAULT 2;

IF COL_LENGTH('dbo.PerformanceCycle', 'feedbackQuestionsJson') IS NULL
    ALTER TABLE [dbo].[PerformanceCycle] ADD [feedbackQuestionsJson] NVARCHAR(MAX) NULL;

IF COL_LENGTH('dbo.EmployeeGoalSet', 'attendanceWeightPct') IS NULL
    ALTER TABLE [dbo].[EmployeeGoalSet] ADD [attendanceWeightPct] DECIMAL(5,2) NULL;
IF COL_LENGTH('dbo.EmployeeGoalSet', 'feedbackWeightPct') IS NULL
    ALTER TABLE [dbo].[EmployeeGoalSet] ADD [feedbackWeightPct] DECIMAL(5,2) NULL;
IF COL_LENGTH('dbo.EmployeeGoalSet', 'attendanceScorePct') IS NULL
    ALTER TABLE [dbo].[EmployeeGoalSet] ADD [attendanceScorePct] DECIMAL(7,2) NULL;
IF COL_LENGTH('dbo.EmployeeGoalSet', 'feedbackScorePct') IS NULL
    ALTER TABLE [dbo].[EmployeeGoalSet] ADD [feedbackScorePct] DECIMAL(7,2) NULL;
IF COL_LENGTH('dbo.EmployeeGoalSet', 'attendanceSnapshotJson') IS NULL
    ALTER TABLE [dbo].[EmployeeGoalSet] ADD [attendanceSnapshotJson] NVARCHAR(MAX) NULL;

IF OBJECT_ID('dbo.DisciplineIncident', 'U') IS NULL
    CREATE TABLE [dbo].[DisciplineIncident] (
        [id] INT NOT NULL IDENTITY(1,1),
        [companyId] INT NOT NULL,
        [employeeId] INT NOT NULL,
        [incidentDate] DATE NOT NULL,
        [incidentType] NVARCHAR(30) NOT NULL,
        [severity] NVARCHAR(10) NOT NULL,
        [description] NVARCHAR(1000) NOT NULL,
        [actionTaken] NVARCHAR(20) NOT NULL CONSTRAINT [DisciplineIncident_actionTaken_df] DEFAULT 'NONE',
        [letterId] INT NULL,
        [status] NVARCHAR(20) NOT NULL CONSTRAINT [DisciplineIncident_status_df] DEFAULT 'OPEN',
        [closingNote] NVARCHAR(500) NULL,
        [createdByUserId] INT NULL,
        [deletedAt] DATETIME2 NULL,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [DisciplineIncident_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        [updatedAt] DATETIME2 NOT NULL,
        CONSTRAINT [DisciplineIncident_pkey] PRIMARY KEY CLUSTERED ([id])
    );

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'DisciplineIncident_companyId_employeeId_incidentDate_idx' AND object_id = OBJECT_ID('dbo.DisciplineIncident'))
    CREATE NONCLUSTERED INDEX [DisciplineIncident_companyId_employeeId_incidentDate_idx] ON [dbo].[DisciplineIncident]([companyId], [employeeId], [incidentDate]);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'DisciplineIncident_companyId_status_idx' AND object_id = OBJECT_ID('dbo.DisciplineIncident'))
    CREATE NONCLUSTERED INDEX [DisciplineIncident_companyId_status_idx] ON [dbo].[DisciplineIncident]([companyId], [status]);

IF OBJECT_ID('dbo.FeedbackRequest', 'U') IS NULL
    CREATE TABLE [dbo].[FeedbackRequest] (
        [id] INT NOT NULL IDENTITY(1,1),
        [companyId] INT NOT NULL,
        [goalSetId] INT NOT NULL,
        [employeeId] INT NOT NULL,
        [raterEmployeeId] INT NOT NULL,
        [relation] NVARCHAR(20) NOT NULL,
        [status] NVARCHAR(20) NOT NULL CONSTRAINT [FeedbackRequest_status_df] DEFAULT 'PENDING',
        [dueDate] DATE NULL,
        [comment] NVARCHAR(1000) NULL,
        [declineReason] NVARCHAR(500) NULL,
        [requestedByUserId] INT NULL,
        [submittedAt] DATETIME2 NULL,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [FeedbackRequest_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        [updatedAt] DATETIME2 NOT NULL,
        CONSTRAINT [FeedbackRequest_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [FeedbackRequest_goalSetId_raterEmployeeId_key] UNIQUE NONCLUSTERED ([goalSetId], [raterEmployeeId])
    );

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'FeedbackRequest_companyId_raterEmployeeId_status_idx' AND object_id = OBJECT_ID('dbo.FeedbackRequest'))
    CREATE NONCLUSTERED INDEX [FeedbackRequest_companyId_raterEmployeeId_status_idx] ON [dbo].[FeedbackRequest]([companyId], [raterEmployeeId], [status]);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'FeedbackRequest_companyId_employeeId_idx' AND object_id = OBJECT_ID('dbo.FeedbackRequest'))
    CREATE NONCLUSTERED INDEX [FeedbackRequest_companyId_employeeId_idx] ON [dbo].[FeedbackRequest]([companyId], [employeeId]);

IF OBJECT_ID('dbo.FeedbackAnswer', 'U') IS NULL
    CREATE TABLE [dbo].[FeedbackAnswer] (
        [id] INT NOT NULL IDENTITY(1,1),
        [requestId] INT NOT NULL,
        [questionCode] NVARCHAR(30) NOT NULL,
        [questionText] NVARCHAR(300) NOT NULL,
        [rating] INT NOT NULL,
        [comment] NVARCHAR(500) NULL,
        CONSTRAINT [FeedbackAnswer_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [FeedbackAnswer_requestId_fkey] FOREIGN KEY ([requestId]) REFERENCES [dbo].[FeedbackRequest]([id]) ON DELETE CASCADE ON UPDATE NO ACTION
    );

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'FeedbackAnswer_requestId_idx' AND object_id = OBJECT_ID('dbo.FeedbackAnswer'))
    CREATE NONCLUSTERED INDEX [FeedbackAnswer_requestId_idx] ON [dbo].[FeedbackAnswer]([requestId]);
