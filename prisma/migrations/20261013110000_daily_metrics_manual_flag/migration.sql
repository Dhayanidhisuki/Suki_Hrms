ALTER TABLE [dbo].[DailyAttendance] ADD [metricsManual] BIT NOT NULL CONSTRAINT [DF_DailyAttendance_metricsManual] DEFAULT 0;
