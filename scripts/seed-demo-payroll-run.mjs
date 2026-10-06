/**
 * Rolls up the already-seeded DailyAttendance into a finalized
 * MonthlyAttendanceSummary per employee for September 2026 (fully inside
 * the 60-day attendance window seeded earlier), creates a PayrollRun for
 * that month, and calls the REAL calculatePayrollRun() engine — not a mock.
 * Needs the statutory masters from seed-demo-statutory-recruitment.mjs to
 * already be in place.
 *
 * SAFETY: refuses to run against anything but a database literally named
 * "hrmsdemo". Idempotent — skips the summary roll-up/run creation if either
 * already exists; re-running calculatePayrollRun on an existing run is safe
 * (it upserts PayrollLine by [payrollRunId, employeeId]).
 *
 * Must run via tsx (not plain node) — it imports the real calculation
 * engine from src/lib/payrollCalculation.ts, which uses this project's "@/"
 * tsconfig path alias; plain node's native TS support resolves that alias
 * unreliably (confirmed experimentally), tsx handles it correctly.
 *
 *   npx tsx scripts/seed-demo-payroll-run.mjs
 */

import { readFileSync } from "node:fs";

for (const line of readFileSync(new URL("../.env", import.meta.url), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  const v = m[2].trim().replace(/^["']|["']$/g, "");
  if (!process.env[m[1]]) process.env[m[1]] = v;
}

const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();

const YEAR = 2026;
const MONTH = 9; // September — fully inside the 60-day attendance window

async function assertDemoDatabase() {
  const [{ db }] = await prisma.$queryRawUnsafe("SELECT DB_NAME() AS db");
  if (db !== "hrmsdemo") {
    console.error(`REFUSING TO RUN: connected to database "${db}", not "hrmsdemo". Check DATABASE_URL.`);
    process.exit(1);
  }
  console.log(`Connected to "${db}" — confirmed safe to seed.`);
}

function daysInMonth(y, m) {
  return new Date(y, m, 0).getDate();
}

async function rollUpAttendance(companyId) {
  const existing = await prisma.monthlyAttendanceSummary.count({ where: { employee: { companyId }, year: YEAR, month: MONTH } });
  if (existing > 0) {
    console.log(`${existing} MonthlyAttendanceSummary rows already exist for ${YEAR}-${MONTH} — skipping roll-up.`);
    return;
  }

  const employees = await prisma.employee.findMany({ where: { companyId }, select: { id: true } });
  const totalWorkingDays = daysInMonth(YEAR, MONTH);
  const from = new Date(YEAR, MONTH - 1, 1);
  const to = new Date(YEAR, MONTH, 1);

  let n = 0;
  for (const emp of employees) {
    const rows = await prisma.dailyAttendance.findMany({ where: { employeeId: emp.id, date: { gte: from, lt: to } } });
    const count = (status) => rows.filter((r) => r.status === status).length;
    const presentDays = count("Present") + count("HalfDay") * 0.5;
    const absentDays = count("Absent") + count("MissingPunch");
    const weeklyOffCount = count("WeeklyOff");
    const payableDays = totalWorkingDays - weeklyOffCount - absentDays - count("HalfDay") * 0.5;
    const otMinutesTotal = rows.reduce((s, r) => s + (r.otMinutesApproved ?? 0), 0);
    const lateMinutesTotal = rows.reduce((s, r) => s + (r.lateMinutes ?? 0), 0);
    const earlyOutMinutesTotal = rows.reduce((s, r) => s + (r.earlyOutMinutes ?? 0), 0);

    await prisma.monthlyAttendanceSummary.create({
      data: {
        employeeId: emp.id, year: YEAR, month: MONTH,
        totalWorkingDays: totalWorkingDays - weeklyOffCount,
        payableDays, presentDays, absentDays, lopDays: absentDays,
        otMinutesTotal, lateMinutesTotal, earlyOutMinutesTotal,
        status: "READY_FOR_PAYROLL",
        finalizedAt: new Date(), readyForPayrollAt: new Date(), verifiedAt: new Date(),
      },
    });
    n++;
  }
  console.log(`Rolled up MonthlyAttendanceSummary for ${n} employees, ${YEAR}-${String(MONTH).padStart(2, "0")}, all READY_FOR_PAYROLL.`);
}

async function runPayroll(companyId) {
  let run = await prisma.payrollRun.findFirst({ where: { companyId, year: YEAR, month: MONTH } });
  if (!run) {
    run = await prisma.payrollRun.create({ data: { companyId, year: YEAR, month: MONTH } });
    console.log(`Created PayrollRun #${run.id} for ${YEAR}-${MONTH}.`);
  } else {
    console.log(`PayrollRun #${run.id} for ${YEAR}-${MONTH} already exists (status ${run.status}) — re-running calculation on it.`);
  }

  const { calculatePayrollRun } = await import("../src/lib/payrollCalculation.ts");
  const result = await calculatePayrollRun(run.id);
  console.log(`Calculated: ${JSON.stringify(result)}`);

  const lines = await prisma.payrollLine.findMany({ where: { payrollRunId: run.id }, select: { employeeId: true, status: true, grossEarnings: true, netSalary: true, holdReason: true } });
  const totalGross = lines.reduce((s, l) => s + Number(l.grossEarnings ?? 0), 0);
  const totalNet = lines.reduce((s, l) => s + Number(l.netSalary ?? 0), 0);
  console.log(`PayrollRun #${run.id}: ${lines.length} lines, total gross ₹${totalGross.toFixed(2)}, total net ₹${totalNet.toFixed(2)}.`);
  const held = lines.filter((l) => l.status === "HOLD");
  if (held.length > 0) {
    console.log(`${held.length} line(s) on HOLD:`, held.map((l) => `emp ${l.employeeId}: ${l.holdReason}`));
  }
}

async function main() {
  await assertDemoDatabase();
  const company = await prisma.company.findUnique({ where: { code: "DEMO" } });
  if (!company) { console.error('No "DEMO" company found.'); process.exit(1); }

  await rollUpAttendance(company.id);
  await runPayroll(company.id);
  console.log("Done.");
}

main()
  .catch((err) => { console.error(err); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
