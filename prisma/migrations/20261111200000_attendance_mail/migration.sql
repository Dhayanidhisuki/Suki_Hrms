-- 20261111200000_attendance_mail
--
-- Automatic attendance mails (Workforce > Attendance > Attendance Mail):
--   AttendanceMailSchedule: per company, when each mail goes out (set by HR);
--   AttendanceMailLog: one row per run; its unique key stops a mail going
--                      twice for the same day.
--
-- Additive and idempotent: creates two new tables, touches nothing else.
-- Apply with: node scripts/apply-migration.mjs 20261111200000_attendance_mail --apply

IF OBJECT_ID('dbo.AttendanceMailSchedule', 'U') IS NULL
    CREATE TABLE [dbo].[AttendanceMailSchedule] (
        [id]                   INT            IDENTITY(1,1) NOT NULL,
        [companyId]            INT            NOT NULL,
        [employeeDailyEnabled] BIT            NOT NULL CONSTRAINT [AttendanceMailSchedule_employeeDailyEnabled_df] DEFAULT 0,
        [employeeDailyTime]    NVARCHAR(5)    NOT NULL CONSTRAINT [AttendanceMailSchedule_employeeDailyTime_df] DEFAULT '21:15',
        [employeeDailyFor]     NVARCHAR(10)   NOT NULL CONSTRAINT [AttendanceMailSchedule_employeeDailyFor_df] DEFAULT 'TODAY',
        [employeeDailyDays]    NVARCHAR(20)   NOT NULL CONSTRAINT [AttendanceMailSchedule_employeeDailyDays_df] DEFAULT '1,2,3,4,5,6',
        [skipNonWorkingDays]   BIT            NOT NULL CONSTRAINT [AttendanceMailSchedule_skipNonWorkingDays_df] DEFAULT 1,
        [hrDailyEnabled]       BIT            NOT NULL CONSTRAINT [AttendanceMailSchedule_hrDailyEnabled_df] DEFAULT 0,
        [hrDailyTime]          NVARCHAR(5)    NOT NULL CONSTRAINT [AttendanceMailSchedule_hrDailyTime_df] DEFAULT '10:30',
        [hrDailyFor]           NVARCHAR(10)   NOT NULL CONSTRAINT [AttendanceMailSchedule_hrDailyFor_df] DEFAULT 'TODAY',
        [hrDailyDays]          NVARCHAR(20)   NOT NULL CONSTRAINT [AttendanceMailSchedule_hrDailyDays_df] DEFAULT '1,2,3,4,5,6',
        [hrRoleIds]            NVARCHAR(500)  NULL,
        [hrExtraEmails]        NVARCHAR(1000) NULL,
        [hrAttachExcel]        BIT            NOT NULL CONSTRAINT [AttendanceMailSchedule_hrAttachExcel_df] DEFAULT 1,
        [weeklyEnabled]        BIT            NOT NULL CONSTRAINT [AttendanceMailSchedule_weeklyEnabled_df] DEFAULT 0,
        [weekStartDay]         INT            NOT NULL CONSTRAINT [AttendanceMailSchedule_weekStartDay_df] DEFAULT 1,
        [weeklySendDay]        INT            NOT NULL CONSTRAINT [AttendanceMailSchedule_weeklySendDay_df] DEFAULT 6,
        [weeklyTime]           NVARCHAR(5)    NOT NULL CONSTRAINT [AttendanceMailSchedule_weeklyTime_df] DEFAULT '18:00',
        [weeklyToEmployees]    BIT            NOT NULL CONSTRAINT [AttendanceMailSchedule_weeklyToEmployees_df] DEFAULT 1,
        [weeklyToHr]           BIT            NOT NULL CONSTRAINT [AttendanceMailSchedule_weeklyToHr_df] DEFAULT 1,
        [weeklyToManagers]     BIT            NOT NULL CONSTRAINT [AttendanceMailSchedule_weeklyToManagers_df] DEFAULT 0,
        [updatedByUserId]      INT            NULL,
        [createdAt]            DATETIME2      NOT NULL CONSTRAINT [AttendanceMailSchedule_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        [updatedAt]            DATETIME2      NOT NULL,
        CONSTRAINT [AttendanceMailSchedule_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [AttendanceMailSchedule_companyId_key] UNIQUE NONCLUSTERED ([companyId])
    );

IF OBJECT_ID('dbo.AttendanceMailLog', 'U') IS NULL
    CREATE TABLE [dbo].[AttendanceMailLog] (
        [id]           INT           IDENTITY(1,1) NOT NULL,
        [companyId]    INT           NOT NULL,
        [kind]         NVARCHAR(12)  NOT NULL,
        [runKey]       NVARCHAR(40)  NOT NULL,
        [reportFrom]   DATE          NOT NULL,
        [reportTo]     DATE          NOT NULL,
        [status]       NVARCHAR(12)  NOT NULL CONSTRAINT [AttendanceMailLog_status_df] DEFAULT 'RUNNING',
        [sentCount]    INT           NOT NULL CONSTRAINT [AttendanceMailLog_sentCount_df] DEFAULT 0,
        [failedCount]  INT           NOT NULL CONSTRAINT [AttendanceMailLog_failedCount_df] DEFAULT 0,
        [noEmailCount] INT           NOT NULL CONSTRAINT [AttendanceMailLog_noEmailCount_df] DEFAULT 0,
        [error]        NVARCHAR(500) NULL,
        [isTest]       BIT           NOT NULL CONSTRAINT [AttendanceMailLog_isTest_df] DEFAULT 0,
        [startedAt]    DATETIME2     NOT NULL CONSTRAINT [AttendanceMailLog_startedAt_df] DEFAULT CURRENT_TIMESTAMP,
        [finishedAt]   DATETIME2     NULL,
        CONSTRAINT [AttendanceMailLog_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [AttendanceMailLog_companyId_kind_runKey_key] UNIQUE NONCLUSTERED ([companyId], [kind], [runKey])
    );

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'AttendanceMailLog_companyId_startedAt_idx' AND object_id = OBJECT_ID('dbo.AttendanceMailLog'))
    CREATE NONCLUSTERED INDEX [AttendanceMailLog_companyId_startedAt_idx] ON [dbo].[AttendanceMailLog]([companyId], [startedAt]);
