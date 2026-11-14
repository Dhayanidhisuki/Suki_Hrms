/**
 * Phase 6 — the demo's clean payroll pass: August 2026.
 * (Sep + Oct 2026 already have POSTED runs from earlier seeds.)
 *
 * 1. Marks August MonthlyAttendanceSummary rows READY_FOR_PAYROLL (they were
 *    left OPEN) — the same status the time-office final lock sets.
 * 2. Creates the August PayrollRun and calls the REAL calculatePayrollRun()
 *    engine — no typed-in amounts.
 * 3. Walks it through the workflow statuses the routes move it through:
 *    CALCULATED -> APPROVED -> LOCKED -> POSTED.
 *
 *   npx tsx scripts/seed-demo-payroll-august.mts
 */

import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

const ROOT = path.dirname(new URL(import.meta.url).pathname);
const REPO = path.join(ROOT, "..");
for (const envFile of [".env", ".env.local"]) {
  const p = path.join(REPO, envFile);
  if (!existsSync(p)) continue;
  for (const line of readFileSync(p, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (!m) continue;
    process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
}
const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();
const { calculatePayrollRun } = await import("../src/lib/payrollCalculation");

const YEAR = 2026;
const MONTH = 8;

async function assertDemoDatabase() {
  const [{ db }] = await prisma.$queryRawUnsafe<any[]>("SELECT DB_NAME() AS db");
  if (db !== "hrmsdemo") {
    console.error(`REFUSING TO RUN: connected to "${db}", not "hrmsdemo".`);
    process.exit(1);
  }
}

async function main() {
  await assertDemoDatabase();
  const company = await prisma.company.findUnique({ where: { code: "DEMO" } });
  const companyId = company!.id;
  const admin = await prisma.user.findUnique({ where: { email: "admin@demo.suki.hrms" } });

  // roll-up: fill missing summaries, then mark all READY_FOR_PAYROLL
  const employees = await prisma.employee.findMany({ where: { companyId, deletedAt: null }, select: { id: true, employeeCode: true } });
  const from = new Date(Date.UTC(YEAR, MONTH - 1, 1));
  const to = new Date(Date.UTC(YEAR, MONTH, 1));
  const days = new Date(Date.UTC(YEAR, MONTH, 0)).getUTCDate();
  let rolled = 0;
  for (const emp of employees) {
    const existing = await prisma.monthlyAttendanceSummary.findUnique({
      where: { employeeId_year_month: { employeeId: emp.id, year: YEAR, month: MONTH } },
    });
    if (!existing) {
      const rows = await prisma.dailyAttendance.findMany({ where: { employeeId: emp.id, date: { gte: from, lt: to } } });
      const count = (s: string) => rows.filter((r) => r.status === s).length;
      const weeklyOffs = count("WeeklyOff");
      const absent = count("Absent") + count("MissingPunch");
      await prisma.monthlyAttendanceSummary.create({
        data: {
          employeeId: emp.id,
          year: YEAR,
          month: MONTH,
          totalWorkingDays: days - weeklyOffs,
          payableDays: days - weeklyOffs - absent - count("HalfDay") * 0.5,
          presentDays: count("Present") + count("HalfDay") * 0.5,
          absentDays: absent,
          lopDays: absent,
          otMinutesTotal: rows.reduce((s, r) => s + (r.otMinutesApproved ?? 0), 0),
          lateMinutesTotal: rows.reduce((s, r) => s + (r.lateMinutes ?? 0), 0),
          earlyOutMinutesTotal: rows.reduce((s, r) => s + (r.earlyOutMinutes ?? 0), 0),
          status: "READY_FOR_PAYROLL",
        },
      });
      rolled++;
    }
  }
  const marked = await prisma.monthlyAttendanceSummary.updateMany({
    where: { employee: { companyId }, year: YEAR, month: MONTH, status: { in: ["OPEN", "DRAFT"] } },
    data: { status: "READY_FOR_PAYROLL", readyForPayrollAt: new Date() },
  });
  // engine refuses unverified summaries (payrollCalculation.ts:249)
  const verified = await prisma.monthlyAttendanceSummary.updateMany({
    where: { employee: { companyId }, year: YEAR, month: MONTH, verifiedAt: null },
    data: { verifiedAt: new Date(), verifiedByUserId: admin?.id, finalizedAt: new Date() },
  });
  console.log(`August summaries: ${rolled} created, ${marked.count} marked READY_FOR_PAYROLL, ${verified.count} verified`);

  // run + engine
  let run = await prisma.payrollRun.findFirst({ where: { companyId, year: YEAR, month: MONTH } });
  if (!run) {
    run = await prisma.payrollRun.create({ data: { companyId, year: YEAR, month: MONTH } });
    console.log(`PayrollRun #${run.id} created for ${YEAR}-${MONTH}`);
  } else if (!["DRAFT", "CALCULATED"].includes(run.status)) {
    // reopen so a fixed rollup can be recalculated (seed-time equivalent of
    // the /reopen route — only reached on reruns after a bad pass)
    run = await prisma.payrollRun.update({ where: { id: run.id }, data: { status: "CALCULATED" } });
    console.log(`PayrollRun #${run.id} reopened -> CALCULATED`);
  }
  const result = await calculatePayrollRun(run.id);
  console.log(`engine: ${JSON.stringify(result)}`);

  const lines = await prisma.payrollLine.findMany({
    where: { payrollRunId: run.id },
    select: { employeeId: true, status: true, grossEarnings: true, netSalary: true, holdReason: true },
  });
  console.log(`lines: ${lines.length}, gross ₹${lines.reduce((s, l) => s + Number(l.grossEarnings ?? 0), 0).toFixed(2)}, net ₹${lines.reduce((s, l) => s + Number(l.netSalary ?? 0), 0).toFixed(2)}`);
  for (const l of lines.filter((l) => l.status === "HOLD")) console.log(`HOLD: emp ${l.employeeId} — ${l.holdReason}`);

  // workflow: CALCULATED -> APPROVED -> LOCKED -> POSTED
  const now = new Date();
  if (run.status === "CALCULATED" || run.status === "DRAFT") {
    run = await prisma.payrollRun.update({ where: { id: run!.id }, data: { status: "APPROVED", approvedAt: now, approvedByUserId: admin?.id } });
  }
  if (run!.status === "APPROVED") {
    run = await prisma.payrollRun.update({ where: { id: run!.id }, data: { status: "LOCKED" } });
  }
  if (run!.status === "LOCKED") {
    run = await prisma.payrollRun.update({ where: { id: run!.id }, data: { status: "POSTED", postedAt: now, postedByUserId: admin?.id } });
  }
  console.log(`PayrollRun #${run!.id} -> ${run!.status}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
