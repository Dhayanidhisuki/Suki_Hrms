-- Monthly Attendance: per-employee-per-month HR verification flag.
--
-- Replaces the old per-day DailyAttendance.verifiedAt concept with a
-- month-level review layer, independent of `status`, mirroring the existing
-- finalizedAt/finalizedByUserId pattern. A hard precondition for payroll
-- eligibility (see calculatePayrollRun / otIncentiveRegister).
--
-- Additive, nullable columns only — no table rebuild. This matters: this
-- database already has tables whose IDENTITY was stripped by a rebuilding
-- migration (see 20260916192131_add-recruitment-module/DO_NOT_APPLY.md), so
-- nothing here may drop, recreate or re-key a table.
--
-- Already applied by hand on 2026-09-23 via add-monthly-verify-columns.js
-- (same $executeRaw precedent as 000083_double_machine_approval) and
-- recorded here with `prisma migrate resolve --applied`, because
-- `prisma migrate dev`/`deploy` would attempt the poisoned migration above.

ALTER TABLE [dbo].[MonthlyAttendanceSummary] ADD [verifiedAt] DATETIME2 NULL;
ALTER TABLE [dbo].[MonthlyAttendanceSummary] ADD [verifiedByUserId] INT NULL;
