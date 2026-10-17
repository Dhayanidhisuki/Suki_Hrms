-- 20261017120000_project_assignment
--
-- Effective-dated employee <-> project assignments (Masters > Projects >
-- "Assign", and the employee profile's Projects tab): contribution %,
-- effective from/to, optional batch name. Separate from
-- EmployeeProjectAllocation (Payroll's month-wise cost split), which is
-- unchanged. Additive - nothing existing changes.
--
-- Apply with: node scripts/apply-migration.mjs 20261017120000_project_assignment --apply
-- (each statement runs on its own; no BEGIN TRY / GO blocks here).

CREATE TABLE [dbo].[ProjectAssignment] (
    [id] INT IDENTITY(1,1) NOT NULL,
    [companyId] INT NOT NULL,
    [projectId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [contributionPercent] DECIMAL(5,2) NOT NULL,
    [effectiveFrom] DATE NOT NULL,
    [effectiveTo] DATE NULL,
    [batchName] NVARCHAR(100) NULL,
    [remarks] NVARCHAR(500) NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ProjectAssignment_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [ProjectAssignment_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [ProjectAssignment_pkey] PRIMARY KEY CLUSTERED ([id])
);

CREATE NONCLUSTERED INDEX [ProjectAssignment_projectId_effectiveFrom_idx] ON [dbo].[ProjectAssignment]([projectId], [effectiveFrom]);

CREATE NONCLUSTERED INDEX [ProjectAssignment_employeeId_effectiveFrom_idx] ON [dbo].[ProjectAssignment]([employeeId], [effectiveFrom]);

CREATE NONCLUSTERED INDEX [ProjectAssignment_companyId_idx] ON [dbo].[ProjectAssignment]([companyId]);

ALTER TABLE [dbo].[ProjectAssignment] ADD CONSTRAINT [ProjectAssignment_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE [dbo].[ProjectAssignment] ADD CONSTRAINT [ProjectAssignment_projectId_fkey] FOREIGN KEY ([projectId]) REFERENCES [dbo].[Project]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE [dbo].[ProjectAssignment] ADD CONSTRAINT [ProjectAssignment_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
