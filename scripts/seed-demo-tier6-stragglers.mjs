/**
 * Tier 6 cleanup: the 3 models the tier6 batch split missed
 * (SalaryStructure, EmployeeBenefit, SalaryArrear) — grouping gap in how
 * the work was split across agents, not a schema or data issue. Same
 * safety guard and idempotency pattern as every other seed-demo-*.mjs.
 *
 *   node scripts/seed-demo-tier6-stragglers.mjs
 */

import { readFileSync } from 'node:fs';
for (const line of readFileSync(new URL('../.env', import.meta.url), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  const v = m[2].trim().replace(/^["']|["']$/g, '');
  if (!process.env[m[1]]) process.env[m[1]] = v;
}
const { PrismaClient } = await import('@prisma/client');
const prisma = new PrismaClient();

const dbName = (await prisma.$queryRawUnsafe('SELECT DB_NAME() AS n'))[0].n;
if (dbName !== 'hrmsdemo') {
  console.error('REFUSING: DATABASE_URL points at', dbName, 'not hrmsdemo');
  process.exit(1);
}

const companyId = 1;

// --- SalaryStructure (legacy per-employee CTC breakdown) ---
const employees = await prisma.employee.findMany({ where: { companyId, deletedAt: null }, select: { id: true } });
let ssCount = 0;
for (const e of employees) {
  if (await prisma.salaryStructure.findFirst({ where: { employeeId: e.id } })) continue;
  const basic = 25000, hra = 10000, conveyanceAllowance = 1600, medicalAllowance = 1250, specialAllowance = 7150, otherAllowance = 0;
  const monthlyCtc = basic + hra + conveyanceAllowance + medicalAllowance + specialAllowance + otherAllowance;
  await prisma.salaryStructure.create({
    data: {
      employeeId: e.id, basic, hra, conveyanceAllowance, medicalAllowance, specialAllowance, otherAllowance,
      pfApplicable: true, esiApplicable: monthlyCtc <= 21000,
      monthlyCtc, annualCtc: monthlyCtc * 12,
      effectiveFrom: new Date('2024-01-01'), effectiveTo: null,
    },
  });
  ssCount++;
}
console.log('SalaryStructure:', ssCount, 'created');

// --- EmployeeBenefit (link a handful of employees to the BenefitRateByEmployeeType rows a sibling tier6 script seeded) ---
const benefitRates = await prisma.benefitRateByEmployeeType.findMany({ where: { companyId }, select: { id: true } });
let ebCount = 0;
if (benefitRates.length > 0) {
  for (const e of employees.slice(0, 10)) {
    const br = benefitRates[0];
    if (await prisma.employeeBenefit.findFirst({ where: { employeeId: e.id, benefitRateId: br.id } })) continue;
    await prisma.employeeBenefit.create({ data: { employeeId: e.id, benefitRateId: br.id, isActive: true } });
    ebCount++;
  }
}
console.log('EmployeeBenefit:', ebCount, 'created (benefit rates available:', benefitRates.length, ')');

// --- SalaryArrear (one per existing SalaryRevisionRequest, unique FK) ---
const revisions = await prisma.salaryRevisionRequest.findMany({ select: { id: true, employeeId: true, status: true } });
let saCount = 0;
for (const r of revisions) {
  if (await prisma.salaryArrear.findUnique({ where: { salaryRevisionRequestId: r.id } })) continue;
  const oldGross = 44000, revisedGross = 48000, diff = revisedGross - oldGross;
  const grossArrearTotal = diff * 2; // 2-month arrear window
  await prisma.salaryArrear.create({
    data: {
      salaryRevisionRequestId: r.id, employeeId: r.employeeId, companyId,
      oldGross, revisedGross,
      arrearFromYear: 2026, arrearFromMonth: 8, arrearToYear: 2026, arrearToMonth: 9,
      grossArrearTotal, pfArrearTotal: Math.round(grossArrearTotal * 0.12), esiArrearTotal: 0,
      netArrearTotal: Math.round(grossArrearTotal * 0.88),
      status: 'CALCULATED',
    },
  });
  saCount++;
}
console.log('SalaryArrear:', saCount, 'created (revision requests found:', revisions.length, ')');

console.log('Final counts — SalaryStructure:', await prisma.salaryStructure.count({ where: { employee: { companyId } } }));
console.log('Final counts — EmployeeBenefit:', await prisma.employeeBenefit.count({ where: { employee: { companyId } } }));
console.log('Final counts — SalaryArrear:', await prisma.salaryArrear.count({ where: { companyId } }));

await prisma.$disconnect();
