/**
 * Reverts both name-split fix passes for Neo Heights back to exactly what
 * was originally loaded from the Excel extract in step 2: the full
 * "Employee name" string in firstName, lastName empty, fatherName null.
 *
 * The split logic itself (first word = First Name, rest = Last Name, any
 * split-off remainder = Father's Name) was confirmed correct for cases
 * like emp 100705 — but it got applied far more broadly than authorized
 * (368 of 369 employees instead of just the ~41 confirmed concatenated
 * ones). Reverting everyone to the raw Excel state for now; the split can
 * be re-applied narrowly later once reviewed.
 *
 *   node scripts/revert-neo-heights-name-split.mjs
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
  "/private/tmp/claude-501/-Users-sukimacbook01--claude-spares-spare-a65LnA/d5b35d72-7bc8-4417-8075-14081a51d6bd/scratchpad/neo_employees.json";

async function assertDatabase(expected) {
  const [{ db }] = await prisma.$queryRawUnsafe("SELECT DB_NAME() AS db");
  if (db !== expected) {
    console.error(`REFUSING TO RUN: connected to "${db}", not "${expected}".`);
    process.exit(1);
  }
}

async function main() {
  await assertDatabase("neohrms");
  const company = await prisma.company.findUniqueOrThrow({ where: { code: "NEOHEIGHTS" } });
  const rows = JSON.parse(readFileSync(DATA_FILE, "utf8"));

  const employees = await prisma.employee.findMany({
    where: { companyId: company.id },
    select: { id: true, employeeCode: true, firstName: true, lastName: true, fatherName: true },
  });
  const empByCode = new Map(employees.map((e) => [e.employeeCode, e]));

  let reverted = 0,
    alreadyCorrect = 0,
    missing = 0;

  for (const r of rows) {
    const empCode = String(r["Emp code"]).trim();
    const originalName = (r["Employee name"] || "").trim();
    const dbEmp = empByCode.get(empCode);
    if (!dbEmp) {
      missing++;
      continue;
    }
    if (dbEmp.firstName === originalName && dbEmp.lastName === "" && dbEmp.fatherName === null) {
      alreadyCorrect++;
      continue;
    }
    await prisma.employee.update({
      where: { id: dbEmp.id },
      data: { firstName: originalName, lastName: "", fatherName: null },
    });
    reverted++;
  }

  console.log(`Reverted: ${reverted}`);
  console.log(`Already matched Excel: ${alreadyCorrect}`);
  if (missing) console.log(`Employee not found for ${missing} rows`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
