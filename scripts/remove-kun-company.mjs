/**
 * Removes the KUNAERO company and every companyId-scoped row belonging to it
 * from the DEMO database — requested: "remove kun name if in demo hrms
 * anywhere kun is represented".
 *
 * Deletes, in order:
 *   1. role-scoped children (RolePermission) of the 3 KUNAERO roles
 *   2. every model's rows where companyId = KUNAERO.id (auto-scanned — any
 *      delegate that answers companyId queries gets deleteMany'ed)
 *   3. the Company row itself
 *
 * No free-text "kun" exists in DEMO data (verified). DEMO company (id 1) and
 * global rows are untouched. Idempotent — a second run deletes nothing.
 *
 * SAFETY: refuses any DB not named "hrmsdemo".
 *   node scripts/remove-kun-company.mjs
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

const [{ db }] = await prisma.$queryRawUnsafe("SELECT DB_NAME() AS db");
if (db !== "hrmsdemo") {
  console.error(`REFUSING TO RUN: connected to "${db}", not "hrmsdemo".`);
  process.exit(1);
}

const company = await prisma.company.findUnique({ where: { code: "KUNAERO" } });
if (!company) {
  console.log("No KUNAERO company — nothing to remove.");
  process.exit(0);
}
const CID = company.id;
console.log(`Removing ${company.name} (id ${CID}) and all companyId=${CID} rows...`);

// 1. children of KUNAERO roles that aren't companyId-scoped
const roles = await prisma.role.findMany({ where: { companyId: CID }, select: { id: true } });
const roleIds = roles.map((r) => r.id);
const rp = await prisma.rolePermission.deleteMany({ where: { roleId: { in: roleIds } } });
console.log(`rolePermission: ${rp.count}`);

// 2. every delegate that accepts a companyId filter
let total = rp.count;
for (const name of Object.keys(prisma).filter((k) => typeof prisma[k] === "object" && prisma[k] && typeof prisma[k].deleteMany === "function")) {
  try {
    const { count } = await prisma[name].deleteMany({ where: { companyId: CID } });
    if (count > 0) {
      console.log(`${name}: ${count}`);
      total += count;
    }
  } catch (e) {
    if (String(e).includes("Foreign key constraint")) {
      console.log(`${name}: FK-BLOCKED — children remain (see below)`);
    }
  }
}

// 3. the company row itself
const children = await prisma.company.count({ where: { id: CID } });
if (children) {
  await prisma.company.delete({ where: { id: CID } }).catch((e) => {
    console.error(`company delete failed: ${e.message.split("\n")[0]}`);
    process.exit(1);
  });
  console.log("company KUNAERO: deleted");
}
console.log(`\nDone — ${total} scoped rows removed.`);
await prisma.$disconnect();
