-- Filtered indexes.
-- Generated from database "suki_hrms" on 2026-11-05 by regenerate-snapshot.mjs. Do not edit by hand.
CREATE UNIQUE NONCLUSTERED INDEX [ChatGroup_directKey_key] ON [dbo].[ChatGroup] ([directKey]) WHERE ([directKey] IS NOT NULL);
CREATE NONCLUSTERED INDEX [DailyAttendance_leaveConflict_idx] ON [dbo].[DailyAttendance] ([leaveConflictInTime]) WHERE ([leaveConflictInTime] IS NOT NULL);
CREATE UNIQUE NONCLUSTERED INDEX [Employee_userId_key] ON [dbo].[Employee] ([userId]) WHERE ([userId] IS NOT NULL);
CREATE UNIQUE NONCLUSTERED INDEX [UX_InterviewProcess_processCode] ON [dbo].[InterviewProcess] ([processCode]) WHERE ([processCode] IS NOT NULL AND [deletedAt] IS NULL);
CREATE UNIQUE NONCLUSTERED INDEX [SalaryRevisionRequest_appliedRevisionId_key] ON [dbo].[SalaryRevisionRequest] ([appliedRevisionId]) WHERE ([appliedRevisionId] IS NOT NULL);
