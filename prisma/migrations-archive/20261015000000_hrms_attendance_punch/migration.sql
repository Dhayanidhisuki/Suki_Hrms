-- 20261015000000_hrms_attendance_punch
--
-- Third attendance capture method alongside app/biometric sync: an in-app
-- (HRMS) GPS + camera-liveness punch in/out, gated per company. Additive
-- only — existing app/biometric rows and behaviour are untouched.
--
-- hrmsAttendancePunchEnabled: per-company opt-in, default off (superadmin
-- quick toggle, see src/app/superadmin/companies/page.tsx).
-- inPhoto/outPhoto on AttendanceSourceDay: the liveness selfie captured at
-- punch time (base64 data URL), hrms source only, audit evidence only.

ALTER TABLE [dbo].[Company] ADD [hrmsAttendancePunchEnabled] BIT NOT NULL CONSTRAINT [DF_Company_hrmsAttendancePunchEnabled] DEFAULT 0;

ALTER TABLE [dbo].[AttendanceSourceDay] ADD [inPhoto] NVARCHAR(MAX) NULL;
ALTER TABLE [dbo].[AttendanceSourceDay] ADD [outPhoto] NVARCHAR(MAX) NULL;
