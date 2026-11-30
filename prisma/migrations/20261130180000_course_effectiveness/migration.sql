-- 20261130180000_course_effectiveness
--
-- Manager evaluation after an online course (classroom sessions already have
-- TrainingEffectiveness, which needs a session). One row per course enrolment
-- and repeat cycle.
-- Additive and idempotent — one new table and its indexes; nothing existing
-- is changed.
--
-- Apply with: node scripts/apply-migration.mjs 20261130180000_course_effectiveness --apply

IF OBJECT_ID('dbo.CourseEffectiveness', 'U') IS NULL
    CREATE TABLE [dbo].[CourseEffectiveness] (
        [id] INT NOT NULL IDENTITY(1,1),
        [companyId] INT NOT NULL,
        [enrollmentId] INT NOT NULL,
        [courseId] INT NOT NULL,
        [employeeId] INT NOT NULL,
        [cycle] INT NOT NULL CONSTRAINT [CourseEffectiveness_cycle_df] DEFAULT 1,
        [applicationOfLearning] INT NULL,
        [behavioralChange] INT NULL,
        [skillImprovement] INT NULL,
        [productivityImprovement] INT NULL,
        [qualityImprovement] INT NULL,
        [remarks] NVARCHAR(500) NULL,
        [evaluatedByUserId] INT NULL,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [CourseEffectiveness_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        [updatedAt] DATETIME2 NOT NULL,
        CONSTRAINT [CourseEffectiveness_pkey] PRIMARY KEY CLUSTERED ([id])
    );

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'CourseEffectiveness_companyId_enrollmentId_cycle_key' AND object_id = OBJECT_ID('dbo.CourseEffectiveness'))
    CREATE UNIQUE NONCLUSTERED INDEX [CourseEffectiveness_companyId_enrollmentId_cycle_key] ON [dbo].[CourseEffectiveness]([companyId], [enrollmentId], [cycle]);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'CourseEffectiveness_companyId_employeeId_idx' AND object_id = OBJECT_ID('dbo.CourseEffectiveness'))
    CREATE NONCLUSTERED INDEX [CourseEffectiveness_companyId_employeeId_idx] ON [dbo].[CourseEffectiveness]([companyId], [employeeId]);
