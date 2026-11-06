-- 20261017160000_decimal_value_columns
--
-- Value-type numeric columns (hours, days, percentages, scores, years) were
-- INT and rejected decimals (e.g. Attendance Policy half-day max 4.5 h).
-- They become FLOAT; existing values carry over unchanged. Counts that are
-- genuinely whole (minutes, months, ids, 1–5 ratings) are left as INT.
-- Where a column carries a DEFAULT, the constraint is dropped and re-added
-- around the type change. Idempotent.
--
-- Apply with: node scripts/apply-migration.mjs 20261017160000_decimal_value_columns --apply
-- (each statement runs on its own; the runner splits on ';', so no ';' inside a statement).

-- AttendancePolicy -------------------------------------------------------
IF EXISTS (SELECT 1 FROM sys.columns c JOIN sys.types t ON c.user_type_id = t.user_type_id WHERE c.object_id = OBJECT_ID('dbo.AttendancePolicy') AND c.name = 'halfDayMinHours' AND t.name = 'int')
    ALTER TABLE [dbo].[AttendancePolicy] ALTER COLUMN [halfDayMinHours] FLOAT NULL;

IF EXISTS (SELECT 1 FROM sys.columns c JOIN sys.types t ON c.user_type_id = t.user_type_id WHERE c.object_id = OBJECT_ID('dbo.AttendancePolicy') AND c.name = 'halfDayMaxHours' AND t.name = 'int')
    ALTER TABLE [dbo].[AttendancePolicy] ALTER COLUMN [halfDayMaxHours] FLOAT NULL;

DECLARE @df1 sysname = (SELECT dc.name FROM sys.default_constraints dc JOIN sys.columns c ON c.object_id = dc.parent_object_id AND c.column_id = dc.parent_column_id WHERE dc.parent_object_id = OBJECT_ID('dbo.AttendancePolicy') AND c.name = 'minFullDayHours')
IF @df1 IS NOT NULL AND EXISTS (SELECT 1 FROM sys.columns c JOIN sys.types t ON c.user_type_id = t.user_type_id WHERE c.object_id = OBJECT_ID('dbo.AttendancePolicy') AND c.name = 'minFullDayHours' AND t.name = 'int')
    EXEC('ALTER TABLE [dbo].[AttendancePolicy] DROP CONSTRAINT [' + @df1 + ']');

IF EXISTS (SELECT 1 FROM sys.columns c JOIN sys.types t ON c.user_type_id = t.user_type_id WHERE c.object_id = OBJECT_ID('dbo.AttendancePolicy') AND c.name = 'minFullDayHours' AND t.name = 'int')
    ALTER TABLE [dbo].[AttendancePolicy] ALTER COLUMN [minFullDayHours] FLOAT NOT NULL;

IF NOT EXISTS (SELECT 1 FROM sys.default_constraints dc JOIN sys.columns c ON c.object_id = dc.parent_object_id AND c.column_id = dc.parent_column_id WHERE dc.parent_object_id = OBJECT_ID('dbo.AttendancePolicy') AND c.name = 'minFullDayHours')
    ALTER TABLE [dbo].[AttendancePolicy] ADD CONSTRAINT [AttendancePolicy_minFullDayHours_df] DEFAULT 8 FOR [minFullDayHours];

-- OTPlan -----------------------------------------------------------------
IF EXISTS (SELECT 1 FROM sys.columns c JOIN sys.types t ON c.user_type_id = t.user_type_id WHERE c.object_id = OBJECT_ID('dbo.OTPlan') AND c.name = 'maxOtHoursPerWeek' AND t.name = 'int')
    ALTER TABLE [dbo].[OTPlan] ALTER COLUMN [maxOtHoursPerWeek] FLOAT NULL;

IF EXISTS (SELECT 1 FROM sys.columns c JOIN sys.types t ON c.user_type_id = t.user_type_id WHERE c.object_id = OBJECT_ID('dbo.OTPlan') AND c.name = 'maxOtHoursPerMonth' AND t.name = 'int')
    ALTER TABLE [dbo].[OTPlan] ALTER COLUMN [maxOtHoursPerMonth] FLOAT NULL;

-- CompOffPolicy.minQualifyingHours (default 4) ---------------------------
DECLARE @df2 sysname = (SELECT dc.name FROM sys.default_constraints dc JOIN sys.columns c ON c.object_id = dc.parent_object_id AND c.column_id = dc.parent_column_id WHERE dc.parent_object_id = OBJECT_ID('dbo.CompOffPolicy') AND c.name = 'minQualifyingHours')
IF @df2 IS NOT NULL AND EXISTS (SELECT 1 FROM sys.columns c JOIN sys.types t ON c.user_type_id = t.user_type_id WHERE c.object_id = OBJECT_ID('dbo.CompOffPolicy') AND c.name = 'minQualifyingHours' AND t.name = 'int')
    EXEC('ALTER TABLE [dbo].[CompOffPolicy] DROP CONSTRAINT [' + @df2 + ']');

IF EXISTS (SELECT 1 FROM sys.columns c JOIN sys.types t ON c.user_type_id = t.user_type_id WHERE c.object_id = OBJECT_ID('dbo.CompOffPolicy') AND c.name = 'minQualifyingHours' AND t.name = 'int')
    ALTER TABLE [dbo].[CompOffPolicy] ALTER COLUMN [minQualifyingHours] FLOAT NOT NULL;

IF NOT EXISTS (SELECT 1 FROM sys.default_constraints dc JOIN sys.columns c ON c.object_id = dc.parent_object_id AND c.column_id = dc.parent_column_id WHERE dc.parent_object_id = OBJECT_ID('dbo.CompOffPolicy') AND c.name = 'minQualifyingHours')
    ALTER TABLE [dbo].[CompOffPolicy] ADD CONSTRAINT [CompOffPolicy_minQualifyingHours_df] DEFAULT 4 FOR [minQualifyingHours];

-- LeaveEncashmentConfig.maxEncashableDays (default 45) -------------------
DECLARE @df3 sysname = (SELECT dc.name FROM sys.default_constraints dc JOIN sys.columns c ON c.object_id = dc.parent_object_id AND c.column_id = dc.parent_column_id WHERE dc.parent_object_id = OBJECT_ID('dbo.LeaveEncashmentConfig') AND c.name = 'maxEncashableDays')
IF @df3 IS NOT NULL AND EXISTS (SELECT 1 FROM sys.columns c JOIN sys.types t ON c.user_type_id = t.user_type_id WHERE c.object_id = OBJECT_ID('dbo.LeaveEncashmentConfig') AND c.name = 'maxEncashableDays' AND t.name = 'int')
    EXEC('ALTER TABLE [dbo].[LeaveEncashmentConfig] DROP CONSTRAINT [' + @df3 + ']');

IF EXISTS (SELECT 1 FROM sys.columns c JOIN sys.types t ON c.user_type_id = t.user_type_id WHERE c.object_id = OBJECT_ID('dbo.LeaveEncashmentConfig') AND c.name = 'maxEncashableDays' AND t.name = 'int')
    ALTER TABLE [dbo].[LeaveEncashmentConfig] ALTER COLUMN [maxEncashableDays] FLOAT NOT NULL;

IF NOT EXISTS (SELECT 1 FROM sys.default_constraints dc JOIN sys.columns c ON c.object_id = dc.parent_object_id AND c.column_id = dc.parent_column_id WHERE dc.parent_object_id = OBJECT_ID('dbo.LeaveEncashmentConfig') AND c.name = 'maxEncashableDays')
    ALTER TABLE [dbo].[LeaveEncashmentConfig] ADD CONSTRAINT [LeaveEncashmentConfig_maxEncashableDays_df] DEFAULT 45 FOR [maxEncashableDays];

-- Trainer.experienceYears -------------------------------------------------
IF EXISTS (SELECT 1 FROM sys.columns c JOIN sys.types t ON c.user_type_id = t.user_type_id WHERE c.object_id = OBJECT_ID('dbo.Trainer') AND c.name = 'experienceYears' AND t.name = 'int')
    ALTER TABLE [dbo].[Trainer] ALTER COLUMN [experienceYears] FLOAT NULL;

-- QuestionBankGroup.passMark ---------------------------------------------
IF EXISTS (SELECT 1 FROM sys.columns c JOIN sys.types t ON c.user_type_id = t.user_type_id WHERE c.object_id = OBJECT_ID('dbo.QuestionBankGroup') AND c.name = 'passMark' AND t.name = 'int')
    ALTER TABLE [dbo].[QuestionBankGroup] ALTER COLUMN [passMark] FLOAT NULL;

-- Assessment.passingScore (default 70) -----------------------------------
DECLARE @df4 sysname = (SELECT dc.name FROM sys.default_constraints dc JOIN sys.columns c ON c.object_id = dc.parent_object_id AND c.column_id = dc.parent_column_id WHERE dc.parent_object_id = OBJECT_ID('dbo.Assessment') AND c.name = 'passingScore')
IF @df4 IS NOT NULL AND EXISTS (SELECT 1 FROM sys.columns c JOIN sys.types t ON c.user_type_id = t.user_type_id WHERE c.object_id = OBJECT_ID('dbo.Assessment') AND c.name = 'passingScore' AND t.name = 'int')
    EXEC('ALTER TABLE [dbo].[Assessment] DROP CONSTRAINT [' + @df4 + ']');

IF EXISTS (SELECT 1 FROM sys.columns c JOIN sys.types t ON c.user_type_id = t.user_type_id WHERE c.object_id = OBJECT_ID('dbo.Assessment') AND c.name = 'passingScore' AND t.name = 'int')
    ALTER TABLE [dbo].[Assessment] ALTER COLUMN [passingScore] FLOAT NOT NULL;

IF NOT EXISTS (SELECT 1 FROM sys.default_constraints dc JOIN sys.columns c ON c.object_id = dc.parent_object_id AND c.column_id = dc.parent_column_id WHERE dc.parent_object_id = OBJECT_ID('dbo.Assessment') AND c.name = 'passingScore')
    ALTER TABLE [dbo].[Assessment] ADD CONSTRAINT [Assessment_passingScore_df] DEFAULT 70 FOR [passingScore];

-- TrainingEffectiveness --------------------------------------------------
IF EXISTS (SELECT 1 FROM sys.columns c JOIN sys.types t ON c.user_type_id = t.user_type_id WHERE c.object_id = OBJECT_ID('dbo.TrainingEffectiveness') AND c.name = 'preScore' AND t.name = 'int')
    ALTER TABLE [dbo].[TrainingEffectiveness] ALTER COLUMN [preScore] FLOAT NULL;

IF EXISTS (SELECT 1 FROM sys.columns c JOIN sys.types t ON c.user_type_id = t.user_type_id WHERE c.object_id = OBJECT_ID('dbo.TrainingEffectiveness') AND c.name = 'postScore' AND t.name = 'int')
    ALTER TABLE [dbo].[TrainingEffectiveness] ALTER COLUMN [postScore] FLOAT NULL;

IF EXISTS (SELECT 1 FROM sys.columns c JOIN sys.types t ON c.user_type_id = t.user_type_id WHERE c.object_id = OBJECT_ID('dbo.TrainingEffectiveness') AND c.name = 'level2Learning' AND t.name = 'int')
    ALTER TABLE [dbo].[TrainingEffectiveness] ALTER COLUMN [level2Learning] FLOAT NULL;

-- TrainingPolicy ---------------------------------------------------------
IF EXISTS (SELECT 1 FROM sys.columns c JOIN sys.types t ON c.user_type_id = t.user_type_id WHERE c.object_id = OBJECT_ID('dbo.TrainingPolicy') AND c.name = 'minAttendancePercent' AND t.name = 'int')
    ALTER TABLE [dbo].[TrainingPolicy] ALTER COLUMN [minAttendancePercent] FLOAT NULL;

IF EXISTS (SELECT 1 FROM sys.columns c JOIN sys.types t ON c.user_type_id = t.user_type_id WHERE c.object_id = OBJECT_ID('dbo.TrainingPolicy') AND c.name = 'minTrainingHoursPerYear' AND t.name = 'int')
    ALTER TABLE [dbo].[TrainingPolicy] ALTER COLUMN [minTrainingHoursPerYear] FLOAT NULL;
