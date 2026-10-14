/**
 * Sends a month's Double Machine & Other Incentive rows that are still in
 * `process` to the approver queue (status `submitted`) — the same step as
 * "Submit for approval" on Payroll → Processing → Double Machine.
 *
 *   node scripts/submit-dm-incentives.mjs --year 2026 --month 9 --company 1          → dry run
 *   node scripts/submit-dm-incentives.mjs --year 2026 --month 9 --company 1 --apply
 *
 * It only submits; it never approves. A row ends up waiting at Approvals →
 * Payroll → Incentive Approval for a person to approve. No user is recorded as
 * the submitter (the script has none), and the activity log says so. Refuses a
 * month whose payroll run is already approved or locked.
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
  console.error("Usage: node scripts/submit-dm-incentives.mjs --year 2026 --month 9 --company 1 [--apply]");
  process.exit(1);
}

const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();

try {
  const run = await prisma.payrollRun.findFirst({ where: { companyId, year, month }, select: { status: true } });
  if (run && (run.status === "APPROVED" || run.status === "LOCKED")) {
    console.error(`Payroll for ${month}/${year} is ${run.status} — nothing can be submitted.`);
    process.exit(1);
  }

  const rows = await prisma.doubleMachineIncentive.findMany({
    where: { companyId, year, month, status: "process" },
    include: { employee: { select: { employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true } } },
  });
  console.log(`Payroll run: ${run?.status ?? "none"}. Rows in 'process' for ${month}/${year}: ${rows.length}`);
  let total = 0;
  for (const r of rows) {
    const t = Number(r.doubleMachine) + Number(r.attendanceBonus) + Number(r.shiftIncentive) + Number(r.otWeeklyInc) + Number(r.employeeR);
    total += t;
    console.log(`  #${r.id}  ${r.employee.oldEmployeeCode ?? r.employee.employeeCode}  ${r.employee.firstName} ${r.employee.lastName}  ₹${t}`);
  }
  console.log(`Total ₹${total}`);

  if (!rows.length) process.exit(0);
  if (!apply) { console.log("\nDry run only — pass --apply to submit these for approval."); process.exit(0); }

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    for (const r of rows) {
      await tx.doubleMachineIncentive.update({
        where: { id: r.id },
        data: { status: "submitted", submittedByUserId: null, submittedAt: now, rejectionReason: null },
      });
      await tx.employeeActivity.create({
        data: {
          employeeId: r.employeeId,
          activityType: "double_machine_submitted",
          module: "double-machine",
          performedByUserId: null,
          oldValue: JSON.stringify({ status: "process" }),
          newValue: JSON.stringify({ status: "submitted" }),
          remarks: "Submitted for approval by script (scripts/submit-dm-incentives.mjs)",
          source: "script",
          relatedRecordId: r.id,
        },
      });
    }
  });
  console.log(`\nSubmitted ${rows.length} row(s) for approval.`);
} finally {
  await prisma.$disconnect();
}
