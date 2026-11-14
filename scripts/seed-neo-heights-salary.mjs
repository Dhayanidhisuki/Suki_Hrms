/**
 * Step 4b of the Neo Heights data onboarding — EmployeeSalaryRevision +
 * EmployeeSalaryComponent, from the "Salary breakup" sheet (355 employees;
 * reference data pulled from the old ERP's salary detail table).
 *
 * Deliberately does NOT try to remap these columns onto the fancier
 * 40-component "Salary components" catalog from the same workbook — that
 * catalog still has no calculation rule / applicability / taxable answer
 * from Accounts (see the Fill status sheet), so guessing the mapping would
 * fabricate meaning the data doesn't have yet. Instead this loads the
 * breakup columns as-is, named the same as the old ERP: BASIC, HRA
 * (= HRA_VAL, the rupee amount — the old ERP's "HRA" column is a percentage,
 * not an amount, and is not loaded), PT, ALLOWANCE1, ALLOWANCE2,
 * OTHER_ALLOW, ESI_ALLOWANCE, PF, WASH_ALLOW.
 *
 * "Effective from" is blank for 96% of rows — falls back to the employee's
 * JobInfo join date where missing (a date is required on the revision).
 *
 *   node scripts/seed-neo-heights-salary.mjs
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

const DATA_FILE =
  "/private/tmp/claude-501/-Users-sukimacbook01--claude-spares-spare-a65LnA/d5b35d72-7bc8-4417-8075-14081a51d6bd/scratchpad/neo_salary_breakup.json";

async function assertDatabase(expected) {
  const [{ db }] = await prisma.$queryRawUnsafe("SELECT DB_NAME() AS db");
  if (db !== expected) {
    console.error(`REFUSING TO RUN: connected to "${db}", not "${expected}".`);
    process.exit(1);
  }
}

function parseDMY(s) {
  if (!s) return null;
  const [d, m, y] = s.split("-").map(Number);
  if (!d || !m || !y) return null;
  return new Date(Date.UTC(y, m - 1, d));
}

const COMPONENTS = [
  { code: "BASIC", name: "Basic Salary", type: "earning", field: "BASIC" },
  { code: "HRA", name: "HRA", type: "earning", field: "HRA_VAL" },
  { code: "PT", name: "PT", type: "deduction", field: "PT" },
  { code: "ALLOWANCE1", name: "Allowance 1", type: "earning", field: "ALLOWANCE1" },
  { code: "ALLOWANCE2", name: "Allowance 2", type: "earning", field: "ALLOWANCE2" },
  { code: "OTHER_ALLOW", name: "Other Allowance", type: "earning", field: "OTHER_ALLOW" },
  { code: "ESI_ALLOWANCE", name: "Esi Allowance", type: "earning", field: "ESI_ALLOWANCE" },
  { code: "PF", name: "PF", type: "deduction", field: "PF" },
  { code: "WASH_ALLOW", name: "Wash Allowance", type: "earning", field: "WASH_ALLOW" },
];

async function main() {
  await assertDatabase("neohrms");
  const company = await prisma.company.findUniqueOrThrow({ where: { code: "NEOHEIGHTS" } });

  const componentIdByCode = new Map();
  for (const c of COMPONENTS) {
    const row = await prisma.salaryComponent.upsert({
      where: { companyId_code: { companyId: company.id, code: c.code } },
      update: { name: c.name, type: c.type },
      create: { companyId: company.id, code: c.code, name: c.name, type: c.type },
    });
    componentIdByCode.set(c.code, row.id);
  }
  console.log(`SalaryComponent upserted: ${COMPONENTS.map((c) => c.code).join(", ")}`);

  const employees = await prisma.employee.findMany({
    where: { companyId: company.id },
    select: { id: true, employeeCode: true, jobInfos: { select: { joinDate: true }, take: 1 } },
  });
  const empByCode = new Map(employees.map((e) => [e.employeeCode, e]));

  const rows = JSON.parse(readFileSync(DATA_FILE, "utf8"));
  console.log(`Loaded ${rows.length} salary breakup rows from export.`);

  let revisionsCreated = 0,
    componentsCreated = 0,
    missingEmp = 0,
    missingDate = 0;

  for (const r of rows) {
    const empCode = String(r["Emp code"]).trim();
    const emp = empByCode.get(empCode);
    if (!emp) {
      missingEmp++;
      continue;
    }
    const grossSalary = Number(r["GROSS_SALARY"]);
    if (Number.isNaN(grossSalary)) continue;
    const netSalary = r["NET_SALARY"] != null ? Number(r["NET_SALARY"]) : null;

    let effectiveFrom = parseDMY(r["Effective from"]) || emp.jobInfos[0]?.joinDate || null;
    if (!effectiveFrom) {
      missingDate++;
      continue;
    }

    const existing = await prisma.employeeSalaryRevision.findFirst({ where: { employeeId: emp.id } });
    const revision = existing
      ? await prisma.employeeSalaryRevision.update({
          where: { id: existing.id },
          data: { grossSalary, netSalary, effectiveFrom },
        })
      : await prisma.employeeSalaryRevision.create({
          data: { employeeId: emp.id, grossSalary, netSalary, effectiveFrom },
        });
    revisionsCreated++;

    for (const c of COMPONENTS) {
      const val = r[c.field];
      if (val === null || val === undefined || val === "") continue;
      const amount = Number(val);
      if (Number.isNaN(amount)) continue;
      await prisma.employeeSalaryComponent.upsert({
        where: {
          salaryRevisionId_salaryComponentId: { salaryRevisionId: revision.id, salaryComponentId: componentIdByCode.get(c.code) },
        },
        update: { amount },
        create: { salaryRevisionId: revision.id, salaryComponentId: componentIdByCode.get(c.code), amount },
      });
      componentsCreated++;
    }
  }

  console.log(`\nEmployeeSalaryRevision upserted: ${revisionsCreated}`);
  console.log(`EmployeeSalaryComponent rows upserted: ${componentsCreated}`);
  if (missingEmp) console.log(`Employee not found for ${missingEmp} rows`);
  if (missingDate) console.log(`Skipped ${missingDate} rows with no effective date and no join date to fall back to`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
