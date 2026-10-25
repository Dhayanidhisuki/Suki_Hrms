/**
 * Backfills the LOAN ("Loan") and SALARY_ADVANCE ("Salary Advance") deduction
 * SalaryComponent rows that the payroll run (src/lib/payrollCalculation.ts)
 * uses to itemise loan installments on the payslip. Company bootstrap seeds new
 * companies with them automatically (src/lib/defaultSalaryComponents.ts); this
 * backfills companies provisioned before those rows existed. Without them the
 * installment is still deducted, just inside "Other Deductions" with no name.
 *
 * Idempotent, and runs across every company by default.
 *
 *   node scripts/seed-loan-salary-components.mjs [companyId]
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

const ROWS = [
  { code: "LOAN", name: "Loan" },
  { code: "SALARY_ADVANCE", name: "Salary Advance" },
];

try {
  const only = process.argv[2] ? Number(process.argv[2]) : null;
  const companies = only
    ? [{ id: only }]
    : await prisma.company.findMany({ where: { deletedAt: null }, select: { id: true } });

  let created = 0;
  let existing = 0;
  for (const { id: companyId } of companies) {
    for (const row of ROWS) {
      const found = await prisma.salaryComponent.findUnique({
        where: { companyId_code: { companyId, code: row.code } },
      });
      if (found) { existing++; continue; }
      await prisma.salaryComponent.create({
        data: { companyId, code: row.code, name: row.name, type: "deduction", isSystemDefined: true },
      });
      created++;
      console.log(`  company ${companyId}: created ${row.code}`);
    }
  }
  console.log(`\nDone — ${created} created, ${existing} already present, across ${companies.length} company(ies).`);
} finally {
  await prisma.$disconnect();
}
