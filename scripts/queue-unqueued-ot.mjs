/**
 * Puts OT days that never entered the approval queue into it.
 *
 * Overtime reaches payroll only after approval on Approvals > Workforce >
 * Overtime. A day enters that queue automatically when attendance is written
 * for an OT-eligible employee, but some days were written before the employee
 * was flagged OT-eligible (or before the queue existed) and still have no
 * approval status, so they could neither be approved nor paid.
 *
 *   node scripts/queue-unqueued-ot.mjs --year 2026 --month 10 --company 1          → dry run
 *   node scripts/queue-unqueued-ot.mjs --year 2026 --month 10 --company 1 --apply
 *
 * It only sets otApprovalStatus = 'pending_manager' on Present / HalfDay /
 * OnDuty days with OT worked > 0 for employees whose current job info allows
 * overtime. It never approves anything and never touches a month that is
 * FROZEN or READY_FOR_PAYROLL.
 */

import { readFileSync } from "node:fs";

for (const line of readFileSync(new URL("../.env", import.meta.url), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  const v = m[2].trim().replace(/^["']|["']$/g, "");
  if (!process.env[m[1]]) process.env[m[1]] = v;
}

const args = process.argv.slice(2);
const arg = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? Number(args[i + 1]) : null; };
const year = arg("year");
const month = arg("month");
const companyId = arg("company");
const apply = args.includes("--apply");
if (!year || !month || !companyId) {
  console.error("Usage: node scripts/queue-unqueued-ot.mjs --year 2026 --month 10 --company 1 [--apply]");
  process.exit(1);
}

const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();

try {
  const monthStart = new Date(Date.UTC(year, month - 1, 1));
  const monthEnd = new Date(Date.UTC(year, month, 1));

  const locked = await prisma.monthlyAttendanceSummary.count({
    where: { year, month, status: { in: ["FROZEN", "READY_FOR_PAYROLL"] }, employee: { companyId } },
  });
  if (locked > 0) {
    console.error(`Refusing: ${year}-${month} is FROZEN / READY_FOR_PAYROLL for ${locked} employees.`);
    process.exit(1);
  }

  const eligible = await prisma.jobInfo.findMany({
    where: { effectiveTo: null, overtimeAllowed: true, employee: { companyId, deletedAt: null } },
    select: { employeeId: true },
  });
  const eligibleIds = eligible.map((j) => j.employeeId);

  const days = await prisma.dailyAttendance.findMany({
    where: {
      employeeId: { in: eligibleIds },
      date: { gte: monthStart, lt: monthEnd },
      status: { in: ["Present", "HalfDay", "OnDuty"] },
      otMinutesCalculated: { gt: 0 },
      otApprovalStatus: null,
    },
    select: { id: true, date: true, otMinutesCalculated: true, employee: { select: { employeeCode: true, firstName: true } } },
    orderBy: [{ employeeId: "asc" }, { date: "asc" }],
  });

  console.log(`${year}-${String(month).padStart(2, "0")} company ${companyId}: ${days.length} OT day(s) of OT-eligible employees have no approval status.`);
  for (const d of days) {
    console.log(`  ${d.date.toISOString().slice(0, 10)}  ${d.employee.employeeCode} ${d.employee.firstName}  raw OT ${d.otMinutesCalculated} min`);
  }

  if (!apply) {
    console.log("\nDry run only — pass --apply to queue them for approval.");
  } else if (days.length > 0) {
    const res = await prisma.dailyAttendance.updateMany({
      where: { id: { in: days.map((d) => d.id) }, otApprovalStatus: null },
      data: { otApprovalStatus: "pending_manager" },
    });
    console.log(`\nQueued ${res.count} day(s) at the reporting-manager stage.`);
  }
} finally {
  await prisma.$disconnect();
}
