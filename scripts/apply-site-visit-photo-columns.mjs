/**
 * Adds checkInPhoto and checkOutPhoto columns to SiteVisitLog.
 * Idempotent — skips columns that already exist.
 *
 *   node scripts/apply-site-visit-photo-columns.mjs           → dry run
 *   node scripts/apply-site-visit-photo-columns.mjs --apply   → execute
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

const apply = process.argv.includes("--apply");

async function columnExists(table, column) {
  const rows = await prisma.$queryRawUnsafe(
    `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME=@p1 AND COLUMN_NAME=@p2`,
    table, column
  );
  return rows.length > 0;
}

async function run() {
  const columns = [
    { name: "checkInPhoto",  ddl: "NVARCHAR(MAX) NULL" },
    { name: "checkOutPhoto", ddl: "NVARCHAR(MAX) NULL" },
  ];
  for (const col of columns) {
    if (await columnExists("SiteVisitLog", col.name)) {
      console.log(`  ✓ ${col.name} already exists — skipped`);
    } else {
      const sql = `ALTER TABLE [SiteVisitLog] ADD [${col.name}] ${col.ddl}`;
      console.log(`  + ${sql}`);
      if (apply) await prisma.$executeRawUnsafe(sql);
    }
  }
  if (!apply) console.log("\nDry run — pass --apply to execute.");
  else console.log("\nDone.");
}

run().catch(console.error).finally(() => prisma.$disconnect());
