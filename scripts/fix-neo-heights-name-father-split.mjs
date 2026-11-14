/**
 * One-off correction for Neo Heights: 31 employees whose "Employee name"
 * field has the father's name run into it (old ERP never populated
 * Father's name separately — see docs/WORKLOG or the onboarding chat for
 * detail). Splits firstName back down to just the employee's own name and
 * fills fatherName with the rest.
 *
 * Split method: if the name's last word repeats earlier in the string,
 * split right after that earlier occurrence ("repeat" — high confidence).
 * Otherwise split the word list in half ("half" — lower confidence, flagged
 * in output for manual review).
 *
 *   node scripts/fix-neo-heights-name-father-split.mjs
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

function splitNameFather(name) {
  const words = name.trim().split(/\s+/);
  if (words.length < 5) return null;
  const last = words[words.length - 1];
  const firstIdx = words.indexOf(last);
  let splitAt, method;
  if (firstIdx !== words.length - 1) {
    splitAt = firstIdx + 1;
    method = "repeat";
  } else {
    splitAt = Math.ceil((words.length + 1) / 2);
    method = "half";
  }
  return {
    employeeName: words.slice(0, splitAt).join(" "),
    fatherName: words.slice(splitAt).join(" "),
    method,
  };
}

async function main() {
  await assertDatabase("neohrms");
  const company = await prisma.company.findUniqueOrThrow({ where: { code: "NEOHEIGHTS" } });
  const rows = JSON.parse(readFileSync(DATA_FILE, "utf8"));

  let updated = 0;
  for (const r of rows) {
    const empCode = String(r["Emp code"]).trim();
    const name = (r["Employee name"] || "").trim();
    const split = splitNameFather(name);
    if (!split) continue;

    const employee = await prisma.employee.findUnique({
      where: { companyId_employeeCode: { companyId: company.id, employeeCode: empCode } },
    });
    if (!employee) continue;

    await prisma.employee.update({
      where: { id: employee.id },
      data: { firstName: split.employeeName, fatherName: split.fatherName },
    });
    updated++;
    console.log(`${empCode} [${split.method}]: "${split.employeeName}" | father: "${split.fatherName}"`);
  }

  console.log(`\nUpdated ${updated} employee records.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
