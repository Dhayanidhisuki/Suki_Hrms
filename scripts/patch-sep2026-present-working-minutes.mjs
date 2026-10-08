/**
 * One-time data patch (2026-10-08): the September 2026 TimeOffice
 * reconciliation (docs/WORKLOG_2026-10-07.md) set DailyAttendance.status =
 * 'Present' on every non-LOP working day, but left workingMinutes = 0 on the
 * days that had no punches. The shared classifier dayStatus()
 * (src/lib/attendanceDayStatus.ts) treats workingMinutes === 0 as Absent
 * regardless of status, so the Monthly Attendance grid showed those days
 * as "A" and the row totals were wrong. Payroll and the monthly summary do
 * not read workingMinutes.
 *
 * This sets workingMinutes = 540 (GENERAL shift 09:30-18:30) on every
 * September 2026 row that is Present with 0 minutes, for active employees,
 * snapshotting each prior row into DailyAttendanceHistory first and writing
 * a JSON backup to backups/.
 *
 *   node scripts/patch-sep2026-present-working-minutes.mjs --dry-run
 *   node scripts/patch-sep2026-present-working-minutes.mjs
 */

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

for (const line of readFileSync(new URL("../.env", import.meta.url), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  const v = m[2].trim().replace(/^["']|["']$/g, "");
  if (!process.env[m[1]]) process.env[m[1]] = v;
}

const DRY_RUN = process.argv.includes("--dry-run");
const YEAR = 2026;
const MONTH = 9; // September
const WORKING_MINUTES = 540;

const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();

try {
  const start = new Date(Date.UTC(YEAR, MONTH - 1, 1));
  const end = new Date(Date.UTC(YEAR, MONTH, 1));

  const rows = await prisma.dailyAttendance.findMany({
    where: {
      date: { gte: start, lt: end },
      status: "Present",
      workingMinutes: 0,
      employee: { deletedAt: null, isActive: true },
    },
    include: { employee: { select: { employeeCode: true, firstName: true, lastName: true } } },
    orderBy: [{ employeeId: "asc" }, { date: "asc" }],
  });

  const perEmployee = new Map();
  for (const r of rows) {
    const k = `${r.employee.employeeCode} ${r.employee.firstName} ${r.employee.lastName ?? ""}`.trim();
    perEmployee.set(k, (perEmployee.get(k) ?? 0) + 1);
  }
  console.log(`${rows.length} Present rows with workingMinutes = 0 in ${YEAR}-${String(MONTH).padStart(2, "0")} across ${perEmployee.size} employees${DRY_RUN ? " (dry run — nothing written)" : ""}.`);
  for (const [k, n] of [...perEmployee.entries()].sort()) console.log(`  ${k.padEnd(32)} ${n}`);

  if (DRY_RUN || rows.length === 0) process.exit(0);

  mkdirSync(new URL("../backups/", import.meta.url), { recursive: true });
  const backupPath = new URL(`../backups/sep2026-present-zero-minutes-before-${Date.now()}.json`, import.meta.url);
  writeFileSync(backupPath, JSON.stringify(rows, null, 2));
  console.log(`Backup written: ${backupPath.pathname}`);

  let updated = 0;
  for (const r of rows) {
    await prisma.$transaction([
      prisma.dailyAttendanceHistory.create({
        data: {
          employeeId: r.employeeId,
          date: r.date,
          status: r.status,
          inTime: r.inTime,
          outTime: r.outTime,
          workingMinutes: r.workingMinutes,
          lateMinutes: r.lateMinutes,
          earlyOutMinutes: r.earlyOutMinutes,
          otMinutesCalculated: r.otMinutesCalculated,
          otMinutesApproved: r.otMinutesApproved,
          otApprovalStatus: r.otApprovalStatus,
          isWeeklyOffWorked: r.isWeeklyOffWorked,
          isHolidayWorked: r.isHolidayWorked,
          source: r.source,
          remarks: r.remarks,
          leaveApplicationId: r.leaveApplicationId,
          inLatitude: r.inLatitude,
          inLongitude: r.inLongitude,
          outLatitude: r.outLatitude,
          outLongitude: r.outLongitude,
          inSource: r.inSource,
          outSource: r.outSource,
          inSourceRef: r.inSourceRef,
          outSourceRef: r.outSourceRef,
          changedByUserId: null,
          changedBySource: "manual",
        },
      }),
      prisma.dailyAttendance.update({
        where: { id: r.id },
        data: { workingMinutes: WORKING_MINUTES },
      }),
    ]);
    updated++;
  }
  console.log(`Updated ${updated} rows: workingMinutes 0 -> ${WORKING_MINUTES}.`);

  const remaining = await prisma.dailyAttendance.count({
    where: { date: { gte: start, lt: end }, status: "Present", workingMinutes: 0, employee: { deletedAt: null, isActive: true } },
  });
  console.log(`Remaining Present rows with 0 minutes: ${remaining}`);
} finally {
  await prisma.$disconnect();
}
