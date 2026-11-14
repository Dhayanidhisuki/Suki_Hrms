/**
 * Follow-up correction for Neo Heights, prompted by a UI screenshot showing
 * emp 100705 "AMAJAD ALAM AFATAB ALAM" un-split (4 words — missed by the
 * first pass, which only scanned 5+ word names).
 *
 * This pass:
 *  1. Re-scans ALL employees for 4+ word names, using ONLY the
 *     "repeated surname" signal (high confidence — father and son sharing
 *     a family surname is the expected real-world pattern, not noise).
 *     Names with no repeat are left untouched — guessing a split there
 *     would risk corrupting a genuinely-4-word single name.
 *  2. For every record this or the first pass split off a father name
 *     from (now firstName = "First Surname"), further splits that
 *     remainder into firstName (first word) / lastName (rest), matching
 *     the convention confirmed against emp 100705: First="AMAJAD",
 *     Last="ALAM", Father="AFATAB ALAM".
 *
 *   node scripts/fix-neo-heights-name-father-split-v2.mjs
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

function repeatSplit(name) {
  const words = name.trim().split(/\s+/);
  if (words.length < 4) return null;
  const last = words[words.length - 1];
  const firstIdx = words.indexOf(last);
  if (firstIdx === words.length - 1) return null; // no repeat
  return {
    employeeName: words.slice(0, firstIdx + 1).join(" "),
    fatherName: words.slice(firstIdx + 1).join(" "),
  };
}

function firstLast(employeeName) {
  const words = employeeName.trim().split(/\s+/);
  return { firstName: words[0], lastName: words.slice(1).join(" ") };
}

async function main() {
  await assertDatabase("neohrms");
  const company = await prisma.company.findUniqueOrThrow({ where: { code: "NEOHEIGHTS" } });
  const rows = JSON.parse(readFileSync(DATA_FILE, "utf8"));

  const employees = await prisma.employee.findMany({
    where: { companyId: company.id },
    select: { id: true, employeeCode: true, firstName: true, fatherName: true },
  });
  const empByCode = new Map(employees.map((e) => [e.employeeCode, e]));

  let newFatherSplit = 0;
  let firstLastSplit = 0;

  for (const r of rows) {
    const empCode = String(r["Emp code"]).trim();
    const originalName = (r["Employee name"] || "").trim();
    const dbEmp = empByCode.get(empCode);
    if (!dbEmp) continue;

    // Determine the "employee name" portion (father name already split off
    // in pass 1, or newly found here), then split first/last off it.
    let employeeNamePortion = dbEmp.firstName; // already father-split if pass 1 touched it
    let fatherName = dbEmp.fatherName;

    if (!fatherName) {
      const split = repeatSplit(originalName);
      if (split) {
        employeeNamePortion = split.employeeName;
        fatherName = split.fatherName;
        newFatherSplit++;
      }
    }

    const { firstName, lastName } = firstLast(employeeNamePortion);
    if (firstName !== dbEmp.firstName || lastName || fatherName !== dbEmp.fatherName) {
      await prisma.employee.update({
        where: { id: dbEmp.id },
        data: { firstName, lastName, fatherName },
      });
      firstLastSplit++;
      console.log(`${empCode}: first="${firstName}" last="${lastName}" father="${fatherName || ""}"`);
    }
  }

  console.log(`\nNew father-name splits (4-word repeat): ${newFatherSplit}`);
  console.log(`Records updated with first/last split: ${firstLastSplit}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
