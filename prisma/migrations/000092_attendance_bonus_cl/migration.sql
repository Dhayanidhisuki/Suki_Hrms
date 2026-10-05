-- AttendanceBonusConfig: optional "Requires Zero CL" gate so HR can
-- disqualify employees who took Casual Leave from the attendance bonus.
ALTER TABLE [dbo].[AttendanceBonusConfig]
ADD [requiresZeroCl] BIT NOT NULL CONSTRAINT [AttendanceBonusConfig_requiresZeroCl_df] DEFAULT 0;
