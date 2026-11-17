-- Performance: industry presets, monthly KPI tracking, competency ratings with
-- a KPI/competency score blend, and a rating-distribution guideline for
-- calibration (docs/PERFORMANCE_INDUSTRY_ENHANCEMENT_2026-11-16.md).
-- Additive only: new nullable / defaulted columns and new tables. Every statement
-- checks first, so running it twice is harmless.
-- Apply with: node scripts/apply-migration.mjs 20261116150000_performance_industry [--apply]

SET XACT_ABORT ON;
BEGIN TRAN;

-- PerformanceCycle: industry preset + score blend (KPI % vs competency %)
IF COL_LENGTH(N'dbo.PerformanceCycle', N'industryPreset') IS NULL ALTER TABLE [dbo].[PerformanceCycle] ADD [industryPreset] NVARCHAR(20) NULL;
IF COL_LENGTH(N'dbo.PerformanceCycle', N'kpiWeightPct') IS NULL ALTER TABLE [dbo].[PerformanceCycle] ADD [kpiWeightPct] DECIMAL(5,2) NOT NULL CONSTRAINT [PerformanceCycle_kpiWeightPct_df] DEFAULT 100;
IF COL_LENGTH(N'dbo.PerformanceCycle', N'competencyWeightPct') IS NULL ALTER TABLE [dbo].[PerformanceCycle] ADD [competencyWeightPct] DECIMAL(5,2) NOT NULL CONSTRAINT [PerformanceCycle_competencyWeightPct_df] DEFAULT 0;

-- EmployeeGoalSet: blend snapshot + the two part-scores behind overallScore
IF COL_LENGTH(N'dbo.EmployeeGoalSet', N'kpiWeightPct') IS NULL ALTER TABLE [dbo].[EmployeeGoalSet] ADD [kpiWeightPct] DECIMAL(5,2) NULL;
IF COL_LENGTH(N'dbo.EmployeeGoalSet', N'competencyWeightPct') IS NULL ALTER TABLE [dbo].[EmployeeGoalSet] ADD [competencyWeightPct] DECIMAL(5,2) NULL;
IF COL_LENGTH(N'dbo.EmployeeGoalSet', N'kpiScorePct') IS NULL ALTER TABLE [dbo].[EmployeeGoalSet] ADD [kpiScorePct] DECIMAL(7,2) NULL;
IF COL_LENGTH(N'dbo.EmployeeGoalSet', N'competencyScorePct') IS NULL ALTER TABLE [dbo].[EmployeeGoalSet] ADD [competencyScorePct] DECIMAL(7,2) NULL;

-- Kpi: how monthly actuals roll up into the assessment actual
IF COL_LENGTH(N'dbo.Kpi', N'aggregation') IS NULL ALTER TABLE [dbo].[Kpi] ADD [aggregation] NVARCHAR(10) NOT NULL CONSTRAINT [Kpi_aggregation_df] DEFAULT 'AVERAGE';

-- RatingScale: soft distribution guideline (% of employees expected in the band)
IF COL_LENGTH(N'dbo.RatingScale', N'guidelinePct') IS NULL ALTER TABLE [dbo].[RatingScale] ADD [guidelinePct] DECIMAL(5,2) NULL;

-- PerformanceCompetency: behaviour / competency items rated in a cycle
IF OBJECT_ID(N'dbo.PerformanceCompetency', N'U') IS NULL CREATE TABLE [dbo].[PerformanceCompetency] ([id] INT NOT NULL IDENTITY(1,1), [cycleId] INT NOT NULL, [code] NVARCHAR(30) NOT NULL, [name] NVARCHAR(150) NOT NULL, [description] NVARCHAR(500) NULL, [weightage] DECIMAL(5,2) NOT NULL, [sortOrder] INT NOT NULL CONSTRAINT [PerformanceCompetency_sortOrder_df] DEFAULT 0, [createdAt] DATETIME2 NOT NULL CONSTRAINT [PerformanceCompetency_createdAt_df] DEFAULT CURRENT_TIMESTAMP, [updatedAt] DATETIME2 NOT NULL, CONSTRAINT [PerformanceCompetency_pkey] PRIMARY KEY CLUSTERED ([id]), CONSTRAINT [PerformanceCompetency_cycleId_code_key] UNIQUE NONCLUSTERED ([cycleId], [code]));
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'PerformanceCompetency_cycleId_fkey') ALTER TABLE [dbo].[PerformanceCompetency] ADD CONSTRAINT [PerformanceCompetency_cycleId_fkey] FOREIGN KEY ([cycleId]) REFERENCES [dbo].[PerformanceCycle]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- GoalSetCompetency: the employee's copy, snapshotted when assessment starts
IF OBJECT_ID(N'dbo.GoalSetCompetency', N'U') IS NULL CREATE TABLE [dbo].[GoalSetCompetency] ([id] INT NOT NULL IDENTITY(1,1), [goalSetId] INT NOT NULL, [competencyId] INT NULL, [code] NVARCHAR(30) NOT NULL, [name] NVARCHAR(150) NOT NULL, [description] NVARCHAR(500) NULL, [weightage] DECIMAL(5,2) NOT NULL, [selfRating] DECIMAL(5,2) NULL, [managerRating] DECIMAL(5,2) NULL, [reviewerRating] DECIMAL(5,2) NULL, [selfComments] NVARCHAR(1000) NULL, [managerComments] NVARCHAR(1000) NULL, [reviewerComments] NVARCHAR(1000) NULL, [createdAt] DATETIME2 NOT NULL CONSTRAINT [GoalSetCompetency_createdAt_df] DEFAULT CURRENT_TIMESTAMP, [updatedAt] DATETIME2 NOT NULL, CONSTRAINT [GoalSetCompetency_pkey] PRIMARY KEY CLUSTERED ([id]), CONSTRAINT [GoalSetCompetency_goalSetId_code_key] UNIQUE NONCLUSTERED ([goalSetId], [code]));
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'GoalSetCompetency_goalSetId_fkey') ALTER TABLE [dbo].[GoalSetCompetency] ADD CONSTRAINT [GoalSetCompetency_goalSetId_fkey] FOREIGN KEY ([goalSetId]) REFERENCES [dbo].[EmployeeGoalSet]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- KpiPeriodActual: monthly actual per employee KPI (HOD / manager entry)
IF OBJECT_ID(N'dbo.KpiPeriodActual', N'U') IS NULL CREATE TABLE [dbo].[KpiPeriodActual] ([id] INT NOT NULL IDENTITY(1,1), [companyId] INT NOT NULL, [goalKpiId] INT NOT NULL, [year] INT NOT NULL, [month] INT NOT NULL, [actualValue] DECIMAL(18,4) NOT NULL, [remarks] NVARCHAR(500) NULL, [enteredByUserId] INT NULL, [createdAt] DATETIME2 NOT NULL CONSTRAINT [KpiPeriodActual_createdAt_df] DEFAULT CURRENT_TIMESTAMP, [updatedAt] DATETIME2 NOT NULL, CONSTRAINT [KpiPeriodActual_pkey] PRIMARY KEY CLUSTERED ([id]), CONSTRAINT [KpiPeriodActual_goalKpiId_year_month_key] UNIQUE NONCLUSTERED ([goalKpiId], [year], [month]));
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'KpiPeriodActual_goalKpiId_fkey') ALTER TABLE [dbo].[KpiPeriodActual] ADD CONSTRAINT [KpiPeriodActual_goalKpiId_fkey] FOREIGN KEY ([goalKpiId]) REFERENCES [dbo].[EmployeeGoalKpi]([id]) ON DELETE CASCADE ON UPDATE CASCADE;
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'KpiPeriodActual_companyId_year_month_idx' AND object_id = OBJECT_ID(N'dbo.KpiPeriodActual')) CREATE NONCLUSTERED INDEX [KpiPeriodActual_companyId_year_month_idx] ON [dbo].[KpiPeriodActual]([companyId], [year], [month]);

COMMIT TRAN;
