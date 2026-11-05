-- 20261104100000_recruitment_flow_redesign
--
-- Recruitment redesign (docs/RECRUITMENT_FLOW_2026-11-04.md):
--   Candidate          Fresher / Experienced capture
--   InterviewSchedule  in-person Unit + optional spot (Cabin 1, ...)
--   DocumentType       which stage a mandatory document is due at, and who it applies to
--   CandidateFollowUp  optional follow-ups on a candidate (new table)
-- plus two data fixes: clearer status names, and a Part Time employee type.
-- Additive and idempotent. Existing rows keep NULL in every new column.
--
-- Apply with: node scripts/apply-migration.mjs 20261104100000_recruitment_flow_redesign --apply

IF COL_LENGTH('dbo.Candidate', 'experienceType') IS NULL
    ALTER TABLE [dbo].[Candidate] ADD [experienceType] NVARCHAR(20) NULL;

IF COL_LENGTH('dbo.Candidate', 'experienceYears') IS NULL
    ALTER TABLE [dbo].[Candidate] ADD [experienceYears] DECIMAL(4, 1) NULL;

IF COL_LENGTH('dbo.Candidate', 'previousCompany') IS NULL
    ALTER TABLE [dbo].[Candidate] ADD [previousCompany] NVARCHAR(150) NULL;

IF COL_LENGTH('dbo.InterviewSchedule', 'unitId') IS NULL
    ALTER TABLE [dbo].[InterviewSchedule] ADD [unitId] INT NULL;

IF COL_LENGTH('dbo.InterviewSchedule', 'meetingSpot') IS NULL
    ALTER TABLE [dbo].[InterviewSchedule] ADD [meetingSpot] NVARCHAR(100) NULL;

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'InterviewSchedule_unitId_fkey')
    EXEC('ALTER TABLE [dbo].[InterviewSchedule] ADD CONSTRAINT [InterviewSchedule_unitId_fkey] FOREIGN KEY ([unitId]) REFERENCES [dbo].[Unit]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION');

IF COL_LENGTH('dbo.DocumentType', 'requiredStage') IS NULL
    ALTER TABLE [dbo].[DocumentType] ADD [requiredStage] NVARCHAR(20) NULL;

IF COL_LENGTH('dbo.DocumentType', 'applicableTo') IS NULL
    ALTER TABLE [dbo].[DocumentType] ADD [applicableTo] NVARCHAR(20) NULL;

IF OBJECT_ID('dbo.CandidateFollowUp', 'U') IS NULL
    CREATE TABLE [dbo].[CandidateFollowUp] (
        [id] INT NOT NULL IDENTITY(1,1),
        [candidateId] INT NOT NULL,
        [dueDate] DATE NOT NULL,
        [dueTime] NVARCHAR(10) NULL,
        [type] NVARCHAR(20) NOT NULL CONSTRAINT [CandidateFollowUp_type_df] DEFAULT 'Call',
        [notes] NVARCHAR(1000) NULL,
        [assignedToId] INT NULL,
        [status] NVARCHAR(20) NOT NULL CONSTRAINT [CandidateFollowUp_status_df] DEFAULT 'Open',
        [outcome] NVARCHAR(1000) NULL,
        [completedAt] DATETIME2 NULL,
        [createdById] INT NULL,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [CandidateFollowUp_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        [updatedAt] DATETIME2 NOT NULL,
        CONSTRAINT [CandidateFollowUp_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [CandidateFollowUp_candidateId_fkey] FOREIGN KEY ([candidateId]) REFERENCES [dbo].[Candidate]([id]) ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT [CandidateFollowUp_assignedToId_fkey] FOREIGN KEY ([assignedToId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION,
        CONSTRAINT [CandidateFollowUp_createdById_fkey] FOREIGN KEY ([createdById]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION
    );

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'CandidateFollowUp_candidateId_idx' AND object_id = OBJECT_ID('dbo.CandidateFollowUp'))
    CREATE NONCLUSTERED INDEX [CandidateFollowUp_candidateId_idx] ON [dbo].[CandidateFollowUp]([candidateId]);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'CandidateFollowUp_status_dueDate_idx' AND object_id = OBJECT_ID('dbo.CandidateFollowUp'))
    CREATE NONCLUSTERED INDEX [CandidateFollowUp_status_dueDate_idx] ON [dbo].[CandidateFollowUp]([status], [dueDate]);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'CandidateFollowUp_assignedToId_idx' AND object_id = OBJECT_ID('dbo.CandidateFollowUp'))
    CREATE NONCLUSTERED INDEX [CandidateFollowUp_assignedToId_idx] ON [dbo].[CandidateFollowUp]([assignedToId]);

-- Clearer status names. Only rows still carrying the old default name change, so
-- anything renamed by hand in Masters > Recruitment Status is left alone.
UPDATE [dbo].[RecruitmentStatus] SET [statusName] = 'Call Cleared' WHERE [statusCode] = 'CALL_INTERVIEW' AND [statusName] = 'Call Interview';
UPDATE [dbo].[RecruitmentStatus] SET [statusName] = 'Awaiting Selection Approval' WHERE [statusCode] = 'FINAL_APPROVAL' AND [statusName] = 'Final Approval';
UPDATE [dbo].[RecruitmentStatus] SET [statusName] = 'Joining Letter Draft' WHERE [statusCode] = 'APPOINTMENT_DRAFT' AND [statusName] = 'Appointment Draft';
UPDATE [dbo].[RecruitmentStatus] SET [statusName] = 'Joining Letter Issued' WHERE [statusCode] = 'APPOINTMENT_ISSUED' AND [statusName] = 'Appointment Issued';
UPDATE [dbo].[RecruitmentStatus] SET [statusName] = 'Joining Letter Accepted' WHERE [statusCode] = 'APPOINTMENT_ACCEPTED' AND [statusName] = 'Appointment Accepted';

-- Part Time in the existing, shared Employee Types master (only if there is no active one).
IF NOT EXISTS (SELECT 1 FROM [dbo].[EmployeeType] WHERE [name] IN ('Part Time', 'Part-Time', 'Part-time Employee', 'Part-Time Employee') AND [isActive] = 1 AND [deletedAt] IS NULL)
    AND NOT EXISTS (SELECT 1 FROM [dbo].[EmployeeType] WHERE [code] = 'ET007')
    INSERT INTO [dbo].[EmployeeType] ([code], [name], [isActive], [createdAt], [updatedAt]) VALUES ('ET007', 'Part Time', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
