-- 20261212150000_learning_reports_appraisal
--
-- Learning → appraisal and skill level certificates:
--   * PerformanceCycle: the Learning score part's weight and rule.
--   * EmployeeGoalSet: the Learning weight snapshot, part score and frozen figures.
--   * TrainingCertificate: which skill and level a level certificate was issued for.
--   * CertificateSetting: the company switch for skill level certificates.
-- Additive and idempotent; a weight of 0 leaves every appraisal score unchanged.
--
-- Apply with: node scripts/apply-migration.mjs 20261212150000_learning_reports_appraisal --apply

IF COL_LENGTH('dbo.PerformanceCycle', 'learningWeightPct') IS NULL
    ALTER TABLE [dbo].[PerformanceCycle] ADD [learningWeightPct] DECIMAL(5,2) NOT NULL CONSTRAINT [PerformanceCycle_learningWeightPct_df] DEFAULT 0;
IF COL_LENGTH('dbo.PerformanceCycle', 'learningRuleJson') IS NULL
    ALTER TABLE [dbo].[PerformanceCycle] ADD [learningRuleJson] NVARCHAR(MAX) NULL;

IF COL_LENGTH('dbo.EmployeeGoalSet', 'learningWeightPct') IS NULL
    ALTER TABLE [dbo].[EmployeeGoalSet] ADD [learningWeightPct] DECIMAL(5,2) NULL;
IF COL_LENGTH('dbo.EmployeeGoalSet', 'learningScorePct') IS NULL
    ALTER TABLE [dbo].[EmployeeGoalSet] ADD [learningScorePct] DECIMAL(7,2) NULL;
IF COL_LENGTH('dbo.EmployeeGoalSet', 'learningSnapshotJson') IS NULL
    ALTER TABLE [dbo].[EmployeeGoalSet] ADD [learningSnapshotJson] NVARCHAR(MAX) NULL;

IF COL_LENGTH('dbo.TrainingCertificate', 'skillId') IS NULL
    ALTER TABLE [dbo].[TrainingCertificate] ADD [skillId] INT NULL;
IF COL_LENGTH('dbo.TrainingCertificate', 'skillLevelId') IS NULL
    ALTER TABLE [dbo].[TrainingCertificate] ADD [skillLevelId] INT NULL;

IF COL_LENGTH('dbo.CertificateSetting', 'skillLevelCertificate') IS NULL
    ALTER TABLE [dbo].[CertificateSetting] ADD [skillLevelCertificate] BIT NOT NULL CONSTRAINT [CertificateSetting_skillLevelCertificate_df] DEFAULT 0;
