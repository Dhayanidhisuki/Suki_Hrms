/**
 * Backfills the LEAVE_LAPSE_PAY SalaryComponent row that the payroll run
 * (src/lib/payrollCalculation.ts → src/lib/lapsedLeavePay.ts) uses to itemise
 * the salary paid for leave days that lapsed unused. Company bootstrap seeds
 * new companies with it automatically (src/lib/defaultSalaryComponents.ts);
 * this backfills companies provisioned before that row existed. Without it the
 * amount is still paid, just under "Other Earnings" instead of its own line.
 *
 * Idempotent, and runs across every company by default.
 *
 *   node scripts/seed-leave-lapse-salary-component.mjs [companyId]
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

try {
  const only = process.argv[2] ? Number(process.argv[2]) : null;
  const companies = only
    ? [{ id: only }]
    : await prisma.company.findMany({ where: { deletedAt: null }, select: { id: true } });

  let created = 0;
  let existing = 0;
  for (const { id: companyId } of companies) {
    const found = await prisma.salaryComponent.findUnique({
      where: { companyId_code: { companyId, code: "LEAVE_LAPSE_PAY" } },
    });
    if (found) { existing++; continue; }
    await prisma.salaryComponent.create({
      data: { companyId, code: "LEAVE_LAPSE_PAY", name: "Leave Lapse Pay", type: "earning", isSystemDefined: false },
    });
    created++;
    console.log(`  company ${companyId}: created LEAVE_LAPSE_PAY`);
  }
  console.log(`\nDone — ${created} created, ${existing} already present, across ${companies.length} company(ies).`);
} finally {
  await prisma.$disconnect();
}
