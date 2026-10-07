/**
 * Applies a prisma/migrations/<name>/migration.sql file as ONE raw SQL batch
 * (not split statement-by-statement like apply-migration.mjs). Use this one
 * instead whenever the file wraps itself in BEGIN TRY/BEGIN TRAN ... COMMIT
 * TRAN/END TRY/BEGIN CATCH — splitting on semicolons breaks that construct
 * (each piece becomes its own batch, and "BEGIN TRY" alone isn't valid
 * T-SQL without its matching END TRY in the same batch). Sending the whole
 * file as one request keeps it as one batch, so the wrapper's rollback-on-
 * error guarantee actually holds.
 *
 *   node scripts/apply-migration-whole.mjs <migration-folder-name>            → dry run (prints the SQL)
 *   node scripts/apply-migration-whole.mjs <migration-folder-name> --apply    → executes
 */

import { readFileSync } from "node:fs";

const migrationName = process.argv[2];
if (!migrationName) {
  console.error("Usage: node scripts/apply-migration-whole.mjs <migration-folder-name> [--apply]");
  process.exit(1);
}

for (const line of readFileSync(new URL("../.env", import.meta.url), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  const v = m[2].trim().replace(/^["']|["']$/g, "");
  if (!process.env[m[1]]) process.env[m[1]] = v;
}

const sqlPath = new URL(`../prisma/migrations/${migrationName}/migration.sql`, import.meta.url);
const sql = readFileSync(sqlPath, "utf8");

const apply = process.argv.includes("--apply");

if (!apply) {
  console.log(sql);
  console.log("\nDry run only — pass --apply to execute against the database as a single batch.");
  process.exit(0);
}

const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();

try {
  await prisma.$executeRawUnsafe(sql);
  console.log("Migration applied successfully.");
} catch (err) {
  console.error("\nMigration FAILED. Error:");
  console.error(err);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
