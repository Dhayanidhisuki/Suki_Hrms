-- 20261105100000_grade_designation_mapping
--
-- A Grade can now be assigned to multiple Designations (banded grades, e.g.
-- one "Associate" grade covering several junior roles) instead of the old
-- one-grade-per-designation link. Grade.designationId stays on the table for
-- any grade that still points at a single designation; a grade with one or
-- more rows here is read through the mapping instead (see
-- src/lib/masters/gradeDesignation.ts).
-- Additive and idempotent — a new table only, no existing table changes.
--
-- Apply with: node scripts/apply-migration.mjs 20261105100000_grade_designation_mapping --apply

IF OBJECT_ID('dbo.GradeDesignationMapping', 'U') IS NULL
    CREATE TABLE [dbo].[GradeDesignationMapping] (
        [id] INT NOT NULL IDENTITY(1,1),
        [gradeId] INT NOT NULL,
        [designationId] INT NOT NULL,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [GradeDesignationMapping_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT [GradeDesignationMapping_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [GradeDesignationMapping_gradeId_designationId_key] UNIQUE NONCLUSTERED ([gradeId], [designationId]),
        CONSTRAINT [GradeDesignationMapping_gradeId_fkey] FOREIGN KEY ([gradeId]) REFERENCES [dbo].[Grade]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION,
        CONSTRAINT [GradeDesignationMapping_designationId_fkey] FOREIGN KEY ([designationId]) REFERENCES [dbo].[Designation]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION
    );

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'GradeDesignationMapping_gradeId_idx' AND object_id = OBJECT_ID('dbo.GradeDesignationMapping'))
    CREATE NONCLUSTERED INDEX [GradeDesignationMapping_gradeId_idx] ON [dbo].[GradeDesignationMapping]([gradeId]);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'GradeDesignationMapping_designationId_idx' AND object_id = OBJECT_ID('dbo.GradeDesignationMapping'))
    CREATE NONCLUSTERED INDEX [GradeDesignationMapping_designationId_idx] ON [dbo].[GradeDesignationMapping]([designationId]);
