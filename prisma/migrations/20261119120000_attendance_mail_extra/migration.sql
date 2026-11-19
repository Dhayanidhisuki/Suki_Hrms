-- 20261119120000_attendance_mail_extra
--
-- Attendance Mail additions (Workforce > Attendance > Attendance Mail):
--   - an optional second send time for the employee daily and the HR daily mail;
--   - rotational-shift employees mailed N minutes after punch in / punch out.
-- Birthday mails need no table: they log in AttendanceMailLog (kind BIRTHDAY).
--
-- Additive and idempotent: one new table, nothing else touched. Code without
-- this table keeps sending the existing mails; the new options stay off.
-- Apply with: node scripts/apply-migration.mjs 20261119120000_attendance_mail_extra --apply

IF OBJECT_ID('dbo.AttendanceMailExtra', 'U') IS NULL
    CREATE TABLE [dbo].[AttendanceMailExtra] (
        [id]                        INT          IDENTITY(1,1) NOT NULL,
        [companyId]                 INT          NOT NULL,
        [employeeDailyTime2]        NVARCHAR(5)  NULL,
        [hrDailyTime2]              NVARCHAR(5)  NULL,
        [rotationalPunchEnabled]    BIT          NOT NULL CONSTRAINT [AttendanceMailExtra_rotationalPunchEnabled_df] DEFAULT 0,
        [rotationalPunchInMinutes]  INT          NOT NULL CONSTRAINT [AttendanceMailExtra_rotationalPunchInMinutes_df] DEFAULT 15,
        [rotationalPunchOutMinutes] INT          NOT NULL CONSTRAINT [AttendanceMailExtra_rotationalPunchOutMinutes_df] DEFAULT 15,
        [updatedByUserId]           INT          NULL,
        [createdAt]                 DATETIME2    NOT NULL CONSTRAINT [AttendanceMailExtra_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        [updatedAt]                 DATETIME2    NOT NULL,
        CONSTRAINT [AttendanceMailExtra_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [AttendanceMailExtra_companyId_key] UNIQUE NONCLUSTERED ([companyId])
    );
