/**
 * Demo: make ESI / PT / TDS show real (non-zero) values in Oct 2026 payroll,
 * so the statutory and payroll reports can be checked for accuracy.
 *
 * Changes (hrmsdemo only, DEMO company only):
 *   - DEMO024/025/026/028: new salary revision from 2026-10-01 at a low wage
 *     (under the ₹21,000 ESI ceiling), JobInfo.esiApplicable = true.
 *   - DEMO001 (MD): new salary revision from 2026-10-01 at ₹1,20,000/month
 *     → real TDS under the new regime.
 *   New revisions keep the old revision's component split, scaled to the new
 *   gross. The old revision is closed on 2026-09-30 (history kept).
 *   - Re-runs Oct 2026 PayrollRun with the REAL calculatePayrollRun engine:
 *     POSTED → CALCULATED → recalc → POSTED. Loan installments the first Oct
 *     run marked "deducted" are put back to "pending" first (and loan totals
 *     reversed), because the engine only picks the next *pending* installment —
 *     without this the recalc would silently drop Oct EMIs.
 *
 * PT needs no change here: JobInfo.professionalTaxApplicable is already true.
 *
 * Default is a dry run (prints before state). Write with --apply.
 *   npx tsx scripts/seed-demo-statutory-eligible.mjs            # dry run
 *   npx tsx scripts/seed-demo-statutory-eligible.mjs --apply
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
const APPLY = process.argv.includes("--apply");

const YEAR = 2026;
const MONTH = 10;
const NEW_FROM = new Date(Date.UTC(2026, 9, 1)); // 2026-10-01
const OLD_TO = new Date(Date.UTC(2026, 8, 30)); // 2026-09-30

// employeeCode → new monthly gross; esi = set JobInfo.esiApplicable true
const TARGETS = [
  { code: "DEMO024", gross: 18000, esi: true },
  { code: "DEMO025", gross: 16500, esi: true },
  { code: "DEMO026", gross: 15000, esi: true },
  { code: "DEMO028", gross: 20000, esi: true },
  { code: "DEMO001", gross: 120000, esi: false },
];

async function assertDemoDatabase() {
  const [{ db }] = await prisma.$queryRawUnsafe("SELECT DB_NAME() AS db");
  if (db !== "hrmsdemo") {
    console.error(`REFUSING TO RUN: connected to database "${db}", not "hrmsdemo". Check DATABASE_URL.`);
    process.exit(1);
  }
  console.log(`Connected to "${db}" — confirmed safe.${APPLY ? "" : " DRY RUN (no writes)."}`);
}

const n = (v) => Number(v ?? 0);

async function lineSummary(runId) {
  const lines = await prisma.payrollLine.findMany({ where: { payrollRunId: runId } });
  const sum = (k) => lines.reduce((s, l) => s + n(l[k]), 0);
  return {
    lines: lines.length,
    gross: sum("grossEarnings"),
    pf: sum("pfEmployee"),
    esi: sum("esiEmployee"),
    pt: sum("professionalTax"),
    tds: sum("tds"),
    net: sum("netSalary"),
    hold: lines.filter((l) => l.status === "HOLD").length,
  };
}

// Scale a revision's component split to a new gross. Rounding drift goes on
// the largest gross-counted earning so the earnings still sum to the gross.
function scaleComponents(components, fromGross, toGross) {
  const factor = toGross / fromGross;
  const comps = components.map((c) => ({ salaryComponentId: c.salaryComponentId, amount: Math.round(n(c.amount) * factor) }));
  const earnIds = new Set(
    components.filter((c) => c.salaryComponent.type === "earning" && c.salaryComponent.includeInGross !== false).map((c) => c.salaryComponentId),
  );
  const earn = comps.filter((c) => earnIds.has(c.salaryComponentId));
  const earnSum = earn.reduce((s, c) => s + c.amount, 0);
  const biggest = [...earn].sort((a, b) => b.amount - a.amount)[0];
  if (biggest) biggest.amount += toGross - earnSum;
  return { comps, factor };
}

// A current revision with no components (DEMO010's 1 Nov promotion, made by
// an approved SalaryRevisionRequest) pays ₹0. Fill it from the previous
// revision's split, scaled to the new gross.
async function fillEmptyRevisions(companyId) {
  const empty = await prisma.employeeSalaryRevision.findMany({
    where: { effectiveTo: null, components: { none: {} }, employee: { companyId } },
    include: { employee: { select: { employeeCode: true } } },
  });
  for (const rev of empty) {
    const prev = await prisma.employeeSalaryRevision.findFirst({
      where: { employeeId: rev.employeeId, id: { not: rev.id }, components: { some: {} } },
      orderBy: { effectiveFrom: "desc" },
      include: { components: { select: { salaryComponentId: true, amount: true, salaryComponent: { select: { type: true, includeInGross: true } } } } },
    });
    if (!prev) { console.log(`  ${rev.employee.employeeCode}: revision #${rev.id} empty, no earlier split to copy — skip`); continue; }
    const { comps, factor } = scaleComponents(prev.components, n(prev.grossSalary), n(rev.grossSalary));
    console.log(`  ${rev.employee.employeeCode}: revision #${rev.id} ₹${n(rev.grossSalary)} filled from #${prev.id} x${factor.toFixed(3)}: ${comps.map((c) => c.amount).join(" + ")}`);
    if (APPLY) await prisma.employeeSalaryComponent.createMany({ data: comps.map((c) => ({ ...c, salaryRevisionId: rev.id })) });
  }
}

// The engine prices every month with the employee's *current* revision. For
// employees whose current revision starts after this month, swap in the
// revision that was in force during the month for the recalc, and return a
// function that puts things back.
async function useMonthRevisions(companyId) {
  const monthStart = new Date(Date.UTC(YEAR, MONTH - 1, 1));
  const monthEnd = new Date(Date.UTC(YEAR, MONTH, 0));
  const later = await prisma.employeeSalaryRevision.findMany({
    where: { effectiveTo: null, effectiveFrom: { gt: monthEnd }, employee: { companyId } },
    include: { employee: { select: { employeeCode: true } } },
  });
  const swaps = [];
  for (const cur of later) {
    const inMonth = await prisma.employeeSalaryRevision.findFirst({
      where: { employeeId: cur.employeeId, effectiveFrom: { lte: monthEnd }, effectiveTo: { gte: monthStart } },
      orderBy: { effectiveFrom: "desc" },
    });
    if (!inMonth) continue;
    swaps.push({ cur, inMonth });
    console.log(`  ${cur.employee.employeeCode}: Oct priced on revision #${inMonth.id} ₹${n(inMonth.grossSalary)} (not current #${cur.id} ₹${n(cur.grossSalary)} from ${cur.effectiveFrom.toISOString().slice(0, 10)})`);
  }
  // A DB trigger rejects overlapping date ranges, so the later revision is
  // parked on a dummy 1900-01-01 range while the in-month one is open-ended.
  const PARK = new Date(Date.UTC(1900, 0, 1));
  for (const { cur, inMonth } of swaps) {
    await prisma.$transaction([
      prisma.employeeSalaryRevision.update({ where: { id: cur.id }, data: { effectiveFrom: PARK, effectiveTo: PARK } }),
      prisma.employeeSalaryRevision.update({ where: { id: inMonth.id }, data: { effectiveTo: null } }),
    ]);
  }
  return async () => {
    for (const { cur, inMonth } of swaps) {
      await prisma.$transaction([
        prisma.employeeSalaryRevision.update({ where: { id: inMonth.id }, data: { effectiveTo: inMonth.effectiveTo } }),
        prisma.employeeSalaryRevision.update({ where: { id: cur.id }, data: { effectiveFrom: cur.effectiveFrom, effectiveTo: null } }),
      ]);
    }
    if (swaps.length) console.log(`  Restored ${swaps.length} current revision(s).`);
  };
}

async function newRevision(emp, target) {
  const cur = emp.salaryRevisions[0];
  if (!cur) throw new Error(`${target.code}: no current salary revision`);
  if (cur.effectiveFrom.getTime() === NEW_FROM.getTime() && n(cur.grossSalary) === target.gross) {
    console.log(`  ${target.code}: already at ₹${target.gross} from 2026-10-01 — skip`);
    return;
  }
  const { comps, factor } = scaleComponents(cur.components, n(cur.grossSalary), target.gross);
  console.log(`  ${target.code}: ₹${n(cur.grossSalary)} → ₹${target.gross} (${comps.length} components, x${factor.toFixed(3)})`);
  if (!APPLY) return;
  await prisma.$transaction(async (tx) => {
    await tx.employeeSalaryRevision.update({ where: { id: cur.id }, data: { effectiveTo: OLD_TO } });
    await tx.employeeSalaryRevision.create({
      data: {
        employeeId: emp.id,
        financialYear: "2026-27",
        grossSalary: target.gross,
        effectiveFrom: NEW_FROM,
        components: { create: comps },
      },
    });
  });
}

async function resetOctInstallments(runId) {
  const insts = await prisma.loanInstallment.findMany({ where: { payrollRunId: runId, status: "deducted" } });
  console.log(`  Loan installments deducted by Oct run: ${insts.length}`);
  if (!APPLY) return;
  for (const i of insts) {
    await prisma.$transaction(async (tx) => {
      const loan = await tx.loan.findUnique({ where: { id: i.loanId } });
      await tx.loanInstallment.update({ where: { id: i.id }, data: { status: "pending", payrollRunId: null, deductedAt: null } });
      await tx.loan.update({
        where: { id: loan.id },
        data: {
          principalPaid: Math.max(0, n(loan.principalPaid) - n(i.principalComponent)),
          interestPaid: Math.max(0, n(loan.interestPaid) - n(i.interestComponent)),
          outstandingBalance: n(loan.outstandingBalance) + n(i.principalComponent),
          installmentsPaid: Math.max(0, loan.installmentsPaid - 1),
          status: "active",
        },
      });
    });
  }
}

async function main() {
  await assertDemoDatabase();
  const company = await prisma.company.findUnique({ where: { code: "DEMO" } });
  if (!company) { console.error('No "DEMO" company.'); process.exit(1); }
  const run = await prisma.payrollRun.findUnique({ where: { companyId_year_month: { companyId: company.id, year: YEAR, month: MONTH } } });
  if (!run) { console.error("No Oct 2026 run."); process.exit(1); }

  console.log(`\nOct 2026 run #${run.id} (${run.status}) BEFORE:`, await lineSummary(run.id));

  console.log("\nSalary revisions:");
  for (const t of TARGETS) {
    const emp = await prisma.employee.findFirst({
      where: { companyId: company.id, employeeCode: t.code },
      select: {
        id: true,
        salaryRevisions: {
          where: { effectiveTo: null },
          take: 1,
          select: { id: true, grossSalary: true, effectiveFrom: true, components: { select: { salaryComponentId: true, amount: true, salaryComponent: { select: { type: true, includeInGross: true } } } } },
        },
      },
    });
    if (!emp) throw new Error(`${t.code} not found`);
    await newRevision(emp, t);
    if (t.esi) {
      console.log(`  ${t.code}: JobInfo.esiApplicable = true`);
      if (APPLY) await prisma.jobInfo.updateMany({ where: { employeeId: emp.id, effectiveTo: null }, data: { esiApplicable: true } });
    }
  }

  console.log("\nEmpty current revisions:");
  await fillEmptyRevisions(company.id);

  console.log("\nLoans:");
  await resetOctInstallments(run.id);

  if (!APPLY) { console.log("\nDry run done. Re-run with --apply to write."); return; }

  // Oct attendance summaries were FROZEN when Oct was first posted; phase 5 of
  // the demo seed reopened them to OPEN afterwards, which makes the engine HOLD
  // every line. Put them back to FROZEN (still verified) before recalculating.
  const refrozen = await prisma.monthlyAttendanceSummary.updateMany({
    where: { employee: { companyId: company.id }, year: YEAR, month: MONTH, status: "OPEN", verifiedAt: { not: null } },
    data: { status: "FROZEN" },
  });
  console.log(`\nOct attendance summaries re-frozen: ${refrozen.count}`);

  // The engine adds a line for every currently-active employee, including
  // ones created after Oct was posted (no Oct attendance). Keep only
  // employees who have an Oct attendance summary — the original Oct run.
  const keepIds = new Set(
    (await prisma.monthlyAttendanceSummary.findMany({ where: { employee: { companyId: company.id }, year: YEAR, month: MONTH }, select: { employeeId: true } })).map((s) => s.employeeId),
  );

  const posted = { postedAt: run.postedAt, postedByUserId: run.postedByUserId, approvedAt: run.approvedAt, approvedByUserId: run.approvedByUserId, lockedAt: run.lockedAt, validatedAt: run.validatedAt, validatedByUserId: run.validatedByUserId, submittedAt: run.submittedAt, submittedByUserId: run.submittedByUserId };
  await prisma.payrollRun.update({ where: { id: run.id }, data: { status: "CALCULATED" } });
  const { calculatePayrollRun } = await import("../src/lib/payrollCalculation.ts");
  console.log("\nRevisions for the Oct recalc:");
  const restore = await useMonthRevisions(company.id);
  let result;
  try {
    result = await calculatePayrollRun(run.id);
  } finally {
    await restore();
  }
  console.log(`\nRecalculated: ${JSON.stringify(result)}`);
  const extra = await prisma.payrollLine.findMany({ where: { payrollRunId: run.id, employeeId: { notIn: [...keepIds] } }, select: { id: true } });
  if (extra.length > 0) {
    const ids = extra.map((l) => l.id);
    await prisma.payrollLineComponent.deleteMany({ where: { payrollLineId: { in: ids } } });
    await prisma.payrollLine.deleteMany({ where: { id: { in: ids } } });
  }
  console.log(`Removed ${extra.length} line(s) for employees not in the original Oct run.`);
  const now = new Date();
  await prisma.payrollRun.update({
    where: { id: run.id },
    data: {
      status: "POSTED",
      validatedAt: posted.validatedAt ?? now, validatedByUserId: posted.validatedByUserId,
      submittedAt: posted.submittedAt ?? now, submittedByUserId: posted.submittedByUserId,
      approvedAt: posted.approvedAt ?? now, approvedByUserId: posted.approvedByUserId,
      lockedAt: posted.lockedAt ?? now,
      postedAt: now, postedByUserId: posted.postedByUserId,
    },
  });
  console.log(`\nOct 2026 run #${run.id} AFTER (POSTED):`, await lineSummary(run.id));
}

main()
  .catch((err) => { console.error(err); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
