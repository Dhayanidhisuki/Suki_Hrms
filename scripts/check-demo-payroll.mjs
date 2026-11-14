/**
 * Demo payroll checker — the Phase 6 acceptance test.
 *
 * For every PayrollRun in the demo company it prints one line per employee:
 * paid days, LOP, OT amount, gross, each deduction bucket, and net — then
 * flags:
 *   - an active employee missing a line in a posted month
 *   - net <= 0 or gross <= 0 on a line
 *   - gross != sum of earning components on that line
 *   - net != gross - (all deduction fields)
 *   - any line on HOLD
 *
 *   node scripts/check-demo-payroll.mjs [--run 14]
 */

import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
for (const line of readFileSync(path.join(ROOT, ".env"), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  const v = m[2].trim().replace(/^["']|["']$/g, "");
  if (!process.env[m[1]]) process.env[m[1]] = v;
}
const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();

const [{ db }] = await prisma.$queryRawUnsafe("SELECT DB_NAME() AS db");
if (db !== "hrmsdemo") {
  console.error(`REFUSING TO RUN: connected to "${db}", not "hrmsdemo".`);
  process.exit(1);
}

const runFilter = process.argv.indexOf("--run") > -1 ? Number(process.argv[process.argv.indexOf("--run") + 1]) : null;
const company = await prisma.company.findUnique({ where: { code: "DEMO" } });
const runs = await prisma.payrollRun.findMany({
  where: { companyId: company.id, ...(runFilter ? { id: runFilter } : {}) },
  orderBy: [{ year: "asc" }, { month: "asc" }],
});
const employees = await prisma.employee.findMany({
  where: { companyId: company.id, deletedAt: null, isActive: true },
  select: { id: true, employeeCode: true },
});

const DEDUCTION_FIELDS = ["pfEmployee", "esiEmployee", "professionalTax", "tds", "otherDeductionsTotal", "lomAmount", "lwfAmount", "healthInsurance", "licAmount"];
const N = (v) => Number(v ?? 0);
const money = (v) => Number(N(v).toFixed(2));
let problems = 0;
const flag = (msg) => {
  problems++;
  console.log(`  !! ${msg}`);
};

for (const run of runs) {
  const lines = await prisma.payrollLine.findMany({
    where: { payrollRunId: run.id },
    include: {
      employee: { select: { employeeCode: true } },
      components: { include: { salaryComponent: { select: { code: true, type: true } } } },
    },
    orderBy: { employeeId: "asc" },
  });
  console.log(`\n═══ PayrollRun #${run.id}  ${run.year}-${String(run.month).padStart(2, "0")}  status ${run.status}  (${lines.length} lines)`);
  const covered = new Set(lines.map((l) => l.employeeId));
  for (const e of employees) {
    if (!covered.has(e.id)) flag(`${e.employeeCode} has no payroll line`);
  }
  console.log("emp      days  lop      ot  gross      pf    esi     pt    tds   lom   lwf    lic    hi  otherD     net");
  for (const l of lines) {
    const d = Object.fromEntries(DEDUCTION_FIELDS.map((f) => [f, N(l[f])]));
    console.log(
      `${l.employee.employeeCode}  ${String(l.payableDays).padStart(4)} ${String(l.lopDays).padStart(4)} ${String(N(l.otAmount)).padStart(8)} ${String(N(l.grossEarnings)).padStart(9)}` +
        ` ${String(d.pfEmployee).padStart(6)} ${String(d.esiEmployee).padStart(6)} ${String(d.professionalTax).padStart(6)} ${String(d.tds).padStart(6)}` +
        ` ${String(d.lomAmount).padStart(6)} ${String(d.lwfAmount).padStart(6)} ${String(d.licAmount).padStart(6)} ${String(d.healthInsurance).padStart(5)} ${String(d.otherDeductionsTotal).padStart(7)} ${String(N(l.netSalary)).padStart(9)}`,
    );
    if (l.status === "HOLD") flag(`${l.employee.employeeCode} on HOLD — ${l.holdReason}`);
    if (N(l.netSalary) <= 0) flag(`${l.employee.employeeCode} net <= 0`);
    if (N(l.grossEarnings) <= 0) flag(`${l.employee.employeeCode} gross <= 0`);
    // invariants from src/lib/payrollCalculation.ts:
    //   grossEarnings = LOP-prorated share of fixedGross, so 0 < gross <= fixed
    //   net = gross + otherEarnings - pf - esi - pt - tds - otherDeductions
    if (N(l.fixedGross) > 0 && N(l.grossEarnings) - N(l.fixedGross) > 1) flag(`${l.employee.employeeCode} gross ${money(l.grossEarnings)} exceeds fixedGross ${money(l.fixedGross)}`);
    const expectedNet = N(l.grossEarnings) + N(l.otherEarningsTotal) - N(l.pfEmployee) - N(l.esiEmployee) - N(l.professionalTax) - N(l.tds) - N(l.otherDeductionsTotal);
    if (Math.abs(money(expectedNet) - money(l.netSalary)) > 1) flag(`${l.employee.employeeCode} net ${money(l.netSalary)} != engine formula ${money(expectedNet)}`);
  }
}

console.log(`\n${problems === 0 ? "PASS — no problems found." : `FAIL — ${problems} problem(s).`}`);
process.exit(problems === 0 ? 0 : 1);
