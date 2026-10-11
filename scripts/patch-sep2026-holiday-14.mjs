/**
 * One-time data patch (2026-10-08): 14 Sep 2026 is a declared holiday
 * (Ganesh Chaturthi, Yearly Leave Calendar), but the September TimeOffice
 * reconciliation (docs/WORKLOG_2026-10-07.md) had written Present / LOP /
 * HalfDay on that day for everyone.
 *
 * For every active company-1 employee in the TimeOffice file (everyone except
 * DEMO01, EMP001, EMP044) whose 14 Sep row has no punches:
 *   - the 14 Sep row becomes status 'Holiday' (late/early/OT/LOM cleared);
 *   - if it was LOP or HalfDay, that LOP / half-day moves to another working
 *     day (a Present row with no punches and no late/early/OT), so each
 *     employee's LOP total — and therefore payable days and payroll — is
 *     unchanged.
 * Every changed row is backed up to backups/ and snapshotted into
 * DailyAttendanceHistory (changedBySource 'manual').
 *
 *   node scripts/patch-sep2026-holiday-14.mjs --dry-run
 *   node scripts/patch-sep2026-holiday-14.mjs
 */

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

for (const line of readFileSync(new URL("../.env", import.meta.url), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  const v = m[2].trim().replace(/^["']|["']$/g, "");
  if (!process.env[m[1]]) process.env[m[1]] = v;
}

const DRY_RUN = process.argv.includes("--dry-run");
const HOLIDAY = new Date(Date.UTC(2026, 8, 14));
const START = new Date(Date.UTC(2026, 8, 1));
const END = new Date(Date.UTC(2026, 9, 1));
const SKIP_CODES = new Set(["DEMO01", "EMP001", "EMP044"]);

const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();
const iso = (d) => d.toISOString().slice(0, 10);

function historyData(r) {
  return {
    employeeId: r.employeeId, date: r.date, status: r.status, inTime: r.inTime, outTime: r.outTime,
    workingMinutes: r.workingMinutes, lateMinutes: r.lateMinutes, earlyOutMinutes: r.earlyOutMinutes,
    otMinutesCalculated: r.otMinutesCalculated, otMinutesApproved: r.otMinutesApproved, otApprovalStatus: r.otApprovalStatus,
    isWeeklyOffWorked: r.isWeeklyOffWorked, isHolidayWorked: r.isHolidayWorked, source: r.source, remarks: r.remarks,
    leaveApplicationId: r.leaveApplicationId, inLatitude: r.inLatitude, inLongitude: r.inLongitude,
    outLatitude: r.outLatitude, outLongitude: r.outLongitude, inSource: r.inSource, outSource: r.outSource,
    inSourceRef: r.inSourceRef, outSourceRef: r.outSourceRef, changedByUserId: null, changedBySource: "manual",
  };
}

try {
  const holidayRows = await prisma.dailyAttendance.findMany({
    where: { date: HOLIDAY, employee: { isActive: true, deletedAt: null, companyId: 1 } },
    include: { employee: { select: { employeeCode: true, firstName: true } } },
  });

  const plan = []; // { row, newStatus, moveTo?: row }
  for (const r of holidayRows) {
    if (SKIP_CODES.has(r.employee.employeeCode)) continue;
    if (r.inTime || r.outTime) continue; // someone actually worked the holiday — leave it
    if (!["Present", "LOP", "HalfDay"].includes(r.status)) continue;
    const entry = { row: r, moveTo: null };
    if (r.status === "LOP" || r.status === "HalfDay") {
      const candidates = await prisma.dailyAttendance.findMany({
        where: {
          employeeId: r.employeeId, date: { gte: START, lt: END, not: HOLIDAY }, status: "Present",
          inTime: null, outTime: null, lateMinutes: 0, earlyOutMinutes: 0, otMinutesCalculated: 0, leaveApplicationId: null,
        },
        orderBy: { date: "asc" },
      });
      if (candidates.length === 0) { console.log(`  ! ${r.employee.employeeCode}: no free working day to move ${r.status} to — left as is`); continue; }
      entry.moveTo = candidates[(r.employeeId * 7 + 3) % candidates.length];
    }
    plan.push(entry);
  }

  console.log(`${plan.length} employees to change (${plan.filter((p) => p.moveTo).length} have LOP/HalfDay to relocate)${DRY_RUN ? " — dry run" : ""}`);
  for (const p of plan.filter((p) => p.moveTo)) {
    console.log(`  ${p.row.employee.employeeCode.padEnd(7)} ${p.row.status} 14 -> ${iso(p.moveTo.date)}`);
  }
  if (DRY_RUN || plan.length === 0) process.exit(0);

  mkdirSync(new URL("../backups/", import.meta.url), { recursive: true });
  const backup = new URL(`../backups/sep2026-holiday14-before-${Date.now()}.json`, import.meta.url);
  writeFileSync(backup, JSON.stringify(plan.flatMap((p) => [p.row, ...(p.moveTo ? [p.moveTo] : [])]), null, 2));
  console.log(`Backup written: ${backup.pathname}`);

  let changed = 0;
  for (const { row, moveTo } of plan) {
    const ops = [
      prisma.dailyAttendanceHistory.create({ data: historyData(row) }),
      prisma.dailyAttendance.update({
        where: { id: row.id },
        data: { status: "Holiday", workingMinutes: 0, lateMinutes: 0, earlyOutMinutes: 0, otMinutesCalculated: 0, lomApprovalStatus: null },
      }),
    ];
    if (moveTo) {
      ops.push(
        prisma.dailyAttendanceHistory.create({ data: historyData(moveTo) }),
        prisma.dailyAttendance.update({ where: { id: moveTo.id }, data: { status: row.status, workingMinutes: 0 } })
      );
    }
    await prisma.$transaction(ops);
    changed++;
  }
  console.log(`Updated ${changed} employees.`);
} finally {
  await prisma.$disconnect();
}
