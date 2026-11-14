/**
 * Step 4a of the Neo Heights data onboarding — LeaveMaster (EL/CL/SL) +
 * LeaveBalance, from the "Leave balances" sheet (last updated 08-08-2026
 * per the old ERP, per the workbook's own notes — may be out of date).
 *
 * The "Leave policy" sheet (days/year, carry-forward) is still blank in the
 * client workbook, so LeaveMaster rows are created with policy defaults
 * only (0 default annual days, no carry-forward) — these need updating via
 * Masters > Leave Types once the client answers Phase 1's Leave policy
 * sheet. Balances are loaded as a single current-balance snapshot for
 * year 2026 (openingBalance = closingBalance = extracted value).
 *
 *   node scripts/seed-neo-heights-leave-balances.mjs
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
  "/private/tmp/claude-501/-Users-sukimacbook01--claude-spares-spare-a65LnA/d5b35d72-7bc8-4417-8075-14081a51d6bd/scratchpad/neo_leave_balances.json";
const YEAR = 2026;

async function assertDatabase(expected) {
  const [{ db }] = await prisma.$queryRawUnsafe("SELECT DB_NAME() AS db");
  if (db !== expected) {
    console.error(`REFUSING TO RUN: connected to "${db}", not "${expected}".`);
    process.exit(1);
  }
}

const LEAVE_TYPES = [
  { code: "EL", name: "Earned Leave", color: "#1D9E75" },
  { code: "CL", name: "Casual Leave", color: "#378ADD" },
  { code: "SL", name: "Sick Leave", color: "#D85A30" },
];

async function main() {
  await assertDatabase("neohrms");
  const company = await prisma.company.findUniqueOrThrow({ where: { code: "NEOHEIGHTS" } });

  const leaveMasterByCode = new Map();
  for (const lt of LEAVE_TYPES) {
    const lm = await prisma.leaveMaster.upsert({
      where: { code: lt.code },
      update: { name: lt.name },
      create: { code: lt.code, name: lt.name },
    });
    leaveMasterByCode.set(lt.code, lm.id);
  }
  console.log(`LeaveMaster upserted: ${LEAVE_TYPES.map((t) => t.code).join(", ")}`);

  const employees = await prisma.employee.findMany({
    where: { companyId: company.id },
    select: { id: true, employeeCode: true },
  });
  const empByCode = new Map(employees.map((e) => [e.employeeCode, e.id]));

  const rows = JSON.parse(readFileSync(DATA_FILE, "utf8"));
  console.log(`Loaded ${rows.length} leave balance rows from export.`);

  const FIELD_TO_CODE = { "CL balance": "CL", "EL / PL balance": "EL", "SL balance": "SL" };
  let created = 0,
    missingEmp = 0;

  for (const r of rows) {
    const empCode = String(r["Emp code"]).trim();
    const employeeId = empByCode.get(empCode);
    if (!employeeId) {
      missingEmp++;
      continue;
    }
    for (const [field, code] of Object.entries(FIELD_TO_CODE)) {
      const val = r[field];
      if (val === null || val === undefined || val === "") continue;
      const balance = Number(val);
      if (Number.isNaN(balance)) continue;
      await prisma.leaveBalance.upsert({
        where: { employeeId_leaveMasterId_year: { employeeId, leaveMasterId: leaveMasterByCode.get(code), year: YEAR } },
        update: { openingBalance: balance, closingBalance: balance },
        create: {
          employeeId,
          leaveMasterId: leaveMasterByCode.get(code),
          year: YEAR,
          openingBalance: balance,
          closingBalance: balance,
        },
      });
      created++;
    }
  }

  console.log(`\nLeaveBalance rows upserted: ${created}`);
  if (missingEmp) console.log(`Employee not found for ${missingEmp} rows`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
