/**
 * One-off: queue weekly-off / holiday days worked BEFORE comp-off candidates
 * existed for OT approval, so HR can settle them as comp-off. New writes are
 * queued automatically (src/lib/attendanceHistory.ts); rows already stored are
 * not re-written by sync, hence this backfill.
 *
 * A day is queued when ALL hold (same rule as src/lib/compOffCandidate.ts):
 *   - the employee's current job record has Overtime Allowed = No
 *   - the day is flagged weekly-off-worked / holiday-worked and is not Absent / MissingPunch
 *   - worked minutes >= the company's Comp-Off Policy minimum (default 4 h),
 *     and the policy counts that day type (default weekly off + holiday)
 *   - the day has no OT decision yet and is not already in the OT queue
 * It sets otApprovalStatus = 'pending_manager' (the built-in Manager -> HR
 * stages); otMinutesCalculated stays 0 — nothing is paid, HR settles it as
 * comp-off. Month-end freezes are checked again when it is approved.
 *
 *   node scripts/backfill-comp-off-candidates.mjs            -> dry run (lists)
 *   node scripts/backfill-comp-off-candidates.mjs --apply    -> writes
 *   optional: --since=2026-09-01   (default: the last 90 days)
 */

import { readFileSync } from "node:fs";

for (const line of readFileSync(new URL("../.env", import.meta.url), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  const v = m[2].trim().replace(/^["']|["']$/g, "");
  if (!process.env[m[1]]) process.env[m[1]] = v;
}

const apply = process.argv.includes("--apply");
const sinceArg = process.argv.find((a) => a.startsWith("--since="))?.slice(8);
const since = sinceArg ? new Date(`${sinceArg}T00:00:00Z`) : new Date(Date.now() - 90 * 86400000);

const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();

const DEFAULT_MIN_HOURS = 4;
const DEFAULT_TYPES = "WEEKLY_OFF,HOLIDAY";

try {
  const rows = await prisma.dailyAttendance.findMany({
    where: {
      date: { gte: since },
      OR: [{ isWeeklyOffWorked: true }, { isHolidayWorked: true }],
      status: { notIn: ["Absent", "MissingPunch"] },
      otApprovalStatus: null,
      otSettlementType: null,
    },
    select: {
      id: true, employeeId: true, date: true, status: true, workingMinutes: true, isWeeklyOffWorked: true, isHolidayWorked: true,
      employee: { select: { companyId: true, employeeCode: true, firstName: true } },
    },
    orderBy: [{ date: "asc" }],
  });

  const policies = new Map();
  const policyOf = async (companyId) => {
    if (!policies.has(companyId)) policies.set(companyId, await prisma.compOffPolicy.findUnique({ where: { companyId } }));
    return policies.get(companyId);
  };
  const eligibility = new Map();
  const otEligible = async (employeeId) => {
    if (!eligibility.has(employeeId)) {
      const j = await prisma.jobInfo.findFirst({ where: { employeeId, effectiveTo: null }, select: { overtimeAllowed: true } });
      eligibility.set(employeeId, j?.overtimeAllowed ?? false);
    }
    return eligibility.get(employeeId);
  };

  const todo = [];
  for (const r of rows) {
    if (await otEligible(r.employeeId)) continue;
    const policy = await policyOf(r.employee.companyId);
    if (policy && !policy.isActive) continue;
    const types = (policy?.qualifyingDayTypes ?? DEFAULT_TYPES).split(",").map((t) => t.trim().toUpperCase());
    const counts = (types.includes("WEEKLY_OFF") && r.isWeeklyOffWorked) || (types.includes("HOLIDAY") && r.isHolidayWorked);
    if (!counts) continue;
    if (r.workingMinutes < (policy?.minQualifyingHours ?? DEFAULT_MIN_HOURS) * 60) continue;
    todo.push(r);
  }

  console.log(`${apply ? "APPLY" : "DRY RUN"} — days since ${since.toISOString().slice(0, 10)}: ${rows.length} weekly-off/holiday days with no OT decision, ${todo.length} qualify as comp-off candidates.`);
  for (const r of todo) {
    console.log(`  ${r.employee.employeeCode} ${r.employee.firstName}  ${r.date.toISOString().slice(0, 10)}  ${Math.floor(r.workingMinutes / 60)}h ${r.workingMinutes % 60}m`);
  }
  if (apply && todo.length) {
    const res = await prisma.dailyAttendance.updateMany({
      where: { id: { in: todo.map((r) => r.id) }, otApprovalStatus: null },
      data: { otApprovalStatus: "pending_manager", otApprovalStage: null },
    });
    console.log(`Queued ${res.count} day(s) for OT approval (settle as comp-off).`);
  } else if (!apply) {
    console.log("Nothing written. Re-run with --apply to queue them.");
  }
} finally {
  await prisma.$disconnect();
}
