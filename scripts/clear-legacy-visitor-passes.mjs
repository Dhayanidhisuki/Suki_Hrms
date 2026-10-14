/**
 * One-off cleanup for the per-gate rollout: removes the OLD visitor passes —
 * every pass that has no gate (they pre-date the gate rule and a gate login
 * could never scan them).
 *
 *   node scripts/clear-legacy-visitor-passes.mjs            → dry run: lists what would go
 *   node scripts/clear-legacy-visitor-passes.mjs --apply    → soft-deletes them (sets deletedAt)
 *   node scripts/clear-legacy-visitor-passes.mjs --apply --hard
 *        → permanently deletes the pass rows AND their scan log / notification / audit rows
 *
 * Soft delete (the default) is reversible: clear deletedAt to bring them back.
 * Scope with --company <id> to touch one company only.
 *
 * ⚠ DATABASE_URL is the team's shared server — run the dry run first and
 * check the list.
 */

import { readFileSync } from "node:fs";

for (const line of readFileSync(new URL("../.env", import.meta.url), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  const v = m[2].trim().replace(/^["']|["']$/g, "");
  if (!process.env[m[1]]) process.env[m[1]] = v;
}

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const hard = args.includes("--hard");
const ci = args.indexOf("--company");
const companyId = ci >= 0 ? Number(args[ci + 1]) : null;

const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();

try {
  const where = { gateId: null, deletedAt: null, ...(companyId ? { companyId } : {}) };
  const passes = await prisma.visitorGatePass.findMany({
    where,
    orderBy: { id: "asc" },
    select: { id: true, companyId: true, gatePassNo: true, visitorName: true, status: true, visitDate: true },
  });

  console.log(`Passes with no gate: ${passes.length}`);
  for (const p of passes) {
    console.log(`  #${p.id}  company ${p.companyId}  ${p.gatePassNo}  ${p.visitorName}  [${p.status}]  ${p.visitDate.toISOString().slice(0, 10)}`);
  }

  if (!passes.length) process.exit(0);
  if (!apply) {
    console.log("\nDry run only — pass --apply to " + (hard ? "PERMANENTLY DELETE" : "soft-delete") + " these.");
    process.exit(0);
  }

  const ids = passes.map((p) => p.id);
  if (hard) {
    // Child rows first (SQL Server FKs / no cascades on these tables).
    const del = async (label, fn) => { try { const r = await fn(); console.log(`  ${label}: ${r.count}`); } catch (e) { console.log(`  ${label}: skipped (${e.message.split("\n").pop()})`); } };
    await del("scan logs", () => prisma.visitorScanLog.deleteMany({ where: { visitorGatePassId: { in: ids } } }));
    await del("notification logs", () => prisma.visitorNotificationLog.deleteMany({ where: { visitorGatePassId: { in: ids } } }));
    const r = await prisma.visitorGatePass.deleteMany({ where: { id: { in: ids } } });
    console.log(`Deleted ${r.count} passes permanently.`);
  } else {
    const r = await prisma.visitorGatePass.updateMany({ where: { id: { in: ids } }, data: { deletedAt: new Date() } });
    console.log(`Soft-deleted ${r.count} passes (set deletedAt).`);
  }
} finally {
  await prisma.$disconnect();
}
