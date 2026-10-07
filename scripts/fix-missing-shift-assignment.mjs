/**
 * One-off: find every employee whose current Job Profile has a shift
 * "mode" set but no actual shift picked —
 *   - shiftAssignmentType = 'GENERAL'    but shiftMasterId is null
 *   - shiftAssignmentType = 'ROTATIONAL' but shiftRotationPlanId is null
 * and, for the GENERAL case only (the company has exactly one ShiftMaster,
 * "General Shift" — confirmed with the user), link them to it. ROTATIONAL
 * gaps are reported only — which rotation plan an employee belongs to is an
 * HR decision this script can't infer, so those are left untouched.
 *
 * Then recomputes DailyAttendance.lateMinutes/earlyOutMinutes/
 * workingMinutes/otMinutesCalculated for each fixed employee's historical
 * rows against the now-linked shift, instead of the flat 8-hour fallback
 * they were calculated under (FALLBACK_STANDARD_SHIFT_MINUTES in
 * src/lib/biometricConversion.ts). Skips any row already approved
 * (otApprovalStatus) or in a frozen/paid payroll month — same rule
 * src/lib/attendanceFreeze.ts enforces everywhere else — and snapshots the
 * previous values to DailyAttendanceHistory before overwriting, same as a
 * human correction through the UI.
 *
 *   node scripts/fix-missing-shift-assignment.mjs            → dry run, prints a report
 *   node scripts/fix-missing-shift-assignment.mjs --apply     → writes the corrections
 */

import { readFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";

for (const line of readFileSync(new URL("../.env", import.meta.url), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  const v = m[2].trim().replace(/^["']|["']$/g, "");
  if (!process.env[m[1]]) process.env[m[1]] = v;
}

const APPLY = process.argv.includes("--apply");
const prisma = new PrismaClient();

function timeStringToMinutes(t) {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + (m || 0);
}
function computeAttendanceMetrics(inTime, outTime, shift) {
  if (!inTime || !outTime || !shift) return { lateMinutes: 0, earlyOutMinutes: 0, workingMinutes: 0, otMinutesCalculated: 0 };
  const inDate = new Date(inTime);
  const outDate = new Date(outTime);
  const inMin = inDate.getUTCHours() * 60 + inDate.getUTCMinutes();
  let outMin = outDate.getUTCHours() * 60 + outDate.getUTCMinutes();
  const shiftStart = timeStringToMinutes(shift.startTime);
  const shiftEndRaw = timeStringToMinutes(shift.endTime);
  const crosses = shiftEndRaw <= shiftStart;
  const shiftEnd = crosses ? shiftEndRaw + 24 * 60 : shiftEndRaw;
  const inDay = inDate.toISOString().slice(0, 10);
  const outDay = outDate.toISOString().slice(0, 10);
  if (inDay !== outDay) outMin += 24 * 60;
  const lateMinutes = Math.max(0, inMin - shiftStart);
  const workingMinutes = Math.max(0, outMin - inMin);
  let earlyOutMinutes = 0;
  let otMinutesCalculated = 0;
  if (outMin < shiftEnd) earlyOutMinutes = shiftEnd - outMin;
  else if (outMin > shiftEnd) otMinutesCalculated = outMin - shiftEnd;
  return { lateMinutes, earlyOutMinutes, workingMinutes, otMinutesCalculated };
}

async function isMonthLocked(employeeId, companyId, year, month) {
  const summary = await prisma.monthlyAttendanceSummary.findUnique({
    where: { employeeId_year_month: { employeeId, year, month } },
    select: { status: true },
  });
  if (summary && ["FROZEN", "READY_FOR_PAYROLL"].includes(summary.status)) return `summary ${summary.status}`;
  const run = await prisma.payrollRun.findFirst({
    where: { companyId, year, month, status: { in: ["APPROVED", "LOCKED", "POSTED"] } },
    select: { status: true },
  });
  return run ? `payroll ${run.status}` : null;
}

async function main() {
  const shiftMasters = await prisma.shiftMaster.findMany({
    where: { deletedAt: null },
    select: { id: true, code: true, name: true, startTime: true, endTime: true, isActive: true },
  });
  console.log(`Shift Masters in the system: ${shiftMasters.map((s) => `${s.code} (${s.name}, ${s.startTime}-${s.endTime})`).join(", ") || "none"}\n`);

  if (shiftMasters.length !== 1) {
    console.log(`Expected exactly one Shift Master to auto-assign; found ${shiftMasters.length}. Stopping — pick the right one manually.`);
    await prisma.$disconnect();
    return;
  }
  const generalShift = shiftMasters[0];

  const jobInfos = await prisma.jobInfo.findMany({
    where: { effectiveTo: null },
    select: {
      employeeId: true,
      shiftAssignmentType: true,
      shiftMasterId: true,
      shiftRotationPlanId: true,
      employee: { select: { employeeCode: true, firstName: true, lastName: true, companyId: true, deletedAt: true } },
    },
  });

  const generalMissing = jobInfos.filter(
    (j) => j.shiftAssignmentType === "GENERAL" && !j.shiftMasterId && j.employee && !j.employee.deletedAt
  );
  const rotationalMissing = jobInfos.filter(
    (j) => j.shiftAssignmentType === "ROTATIONAL" && !j.shiftRotationPlanId && j.employee && !j.employee.deletedAt
  );

  console.log(`Employees with Shift Assignment = General but no Shift picked: ${generalMissing.length}`);
  for (const j of generalMissing) {
    console.log(`  ${j.employee.employeeCode.padEnd(8)} ${j.employee.firstName} ${j.employee.lastName}`);
  }
  console.log(`\nEmployees with Shift Assignment = Rotational but no Rotation Plan picked: ${rotationalMissing.length} (not auto-fixable — needs HR to pick a plan)`);
  for (const j of rotationalMissing) {
    console.log(`  ${j.employee.employeeCode.padEnd(8)} ${j.employee.firstName} ${j.employee.lastName}`);
  }

  if (!APPLY) {
    console.log("\nDry run only — no changes written. Re-run with --apply to link these employees to General Shift and recompute their attendance.");
    await prisma.$disconnect();
    return;
  }

  // 1) Link every General-but-unpicked employee to the one Shift Master.
  for (const j of generalMissing) {
    await prisma.jobInfo.updateMany({
      where: { employeeId: j.employeeId, effectiveTo: null },
      data: { shiftMasterId: generalShift.id },
    });
  }
  console.log(`\nLinked ${generalMissing.length} employee(s) to ${generalShift.name}.`);

  // 2) Recompute their historical DailyAttendance rows against the real shift.
  const employeeIds = generalMissing.map((j) => j.employeeId);
  const rows = await prisma.dailyAttendance.findMany({
    where: { employeeId: { in: employeeIds }, inTime: { not: null }, outTime: { not: null } },
    include: { employee: { select: { employeeCode: true, firstName: true, lastName: true, companyId: true } } },
    orderBy: [{ employeeId: "asc" }, { date: "asc" }],
  });

  let fixedCount = 0;
  let skippedCount = 0;
  const skipReasons = new Map();

  for (const r of rows) {
    const computed = computeAttendanceMetrics(r.inTime, r.outTime, generalShift);
    const mismatch =
      computed.otMinutesCalculated !== r.otMinutesCalculated ||
      computed.lateMinutes !== r.lateMinutes ||
      computed.earlyOutMinutes !== r.earlyOutMinutes ||
      computed.workingMinutes !== r.workingMinutes ||
      r.shiftMasterId !== generalShift.id;
    if (!mismatch) continue;

    if (r.otApprovalStatus === "approved" || r.otApprovalStatus === "rejected") {
      skippedCount++;
      skipReasons.set(`OT already ${r.otApprovalStatus}`, (skipReasons.get(`OT already ${r.otApprovalStatus}`) ?? 0) + 1);
      continue;
    }
    const year = r.date.getUTCFullYear();
    const month = r.date.getUTCMonth() + 1;
    const lockReason = await isMonthLocked(r.employeeId, r.employee.companyId, year, month);
    if (lockReason) {
      skippedCount++;
      skipReasons.set(lockReason, (skipReasons.get(lockReason) ?? 0) + 1);
      continue;
    }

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
        data: {
          shiftMasterId: generalShift.id,
          workingMinutes: computed.workingMinutes,
          lateMinutes: computed.lateMinutes,
          earlyOutMinutes: computed.earlyOutMinutes,
          otMinutesCalculated: computed.otMinutesCalculated,
        },
      }),
    ]);
    fixedCount++;
  }

  console.log(`\nRecomputed ${fixedCount} attendance row(s) against ${generalShift.name}.`);
  if (skippedCount) {
    console.log(`Skipped ${skippedCount} row(s):`);
    for (const [reason, count] of skipReasons) console.log(`  ${count}x — ${reason}`);
  }
  console.log(
    "\nNote: MonthlyAttendanceSummary totals for affected employee/months were NOT recomputed by this script " +
    "— reopen/resync those months on the Monthly Attendance page if their aggregate figures need to reflect this."
  );
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect();
  process.exit(1);
});
