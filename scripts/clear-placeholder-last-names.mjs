/**
 * Blanks placeholder surnames so names render as "Suresh", not "Suresh -".
 *
 * Employee.lastName is a required column, so users cannot leave it empty and
 * type "-" instead. Every screen that builds a display name by concatenating
 * firstName + lastName then renders the placeholder.
 *
 * Only exact, unambiguous placeholders are touched — "-", "--", ".", "NA",
 * "N/A", case-insensitive after trimming. Real short surnames in this database
 * ("Case", "Fnf", "Zero") are left alone.
 *
 * Idempotent. Pair with src/lib/displayName.ts, which also strips these at
 * render time so new ones cannot reach the UI.
 *
 *   node scripts/clear-placeholder-last-names.mjs --dry-run
 *   node scripts/clear-placeholder-last-names.mjs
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

const PLACEHOLDERS = new Set(["-", "--", ".", "na", "n/a"]);
const dryRun = process.argv.includes("--dry-run");

try {
  const all = await prisma.employee.findMany({
    select: { id: true, employeeCode: true, firstName: true, lastName: true },
  });
  const targets = all.filter((e) => PLACEHOLDERS.has((e.lastName ?? "").trim().toLowerCase()));

  if (targets.length === 0) {
    console.log("No placeholder surnames found — nothing to do.");
  } else {
    console.log(`${dryRun ? "Would clear" : "Clearing"} ${targets.length} placeholder surname(s):`);
    for (const e of targets) {
      console.log(`  ${e.employeeCode.padEnd(10)} "${e.firstName} ${e.lastName}" -> "${e.firstName}"`);
      if (!dryRun) {
        await prisma.employee.update({ where: { id: e.id }, data: { lastName: "" } });
      }
    }
  }

  const left = (await prisma.employee.findMany({ select: { lastName: true } }))
    .filter((e) => PLACEHOLDERS.has((e.lastName ?? "").trim().toLowerCase())).length;
  console.log(`\nPlaceholder surnames remaining: ${left}`);
} finally {
  await prisma.$disconnect();
}
