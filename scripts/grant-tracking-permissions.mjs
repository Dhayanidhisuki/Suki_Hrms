/**
 * Grants the Field Tracking permissions to the roles that should have them,
 * for companies that already exist (new companies get them through
 * Superadmin › bootstrap-admin).
 *
 *   workforce.tracking.view    see the map / Day 360
 *   workforce.tracking.manage  choose who is tracked
 *
 * Both go to every role coded company-admin or hr-admin. Give them to other
 * roles (e.g. a Sales Manager role) in Admin › Roles.
 *
 *   node scripts/grant-tracking-permissions.mjs            → dry run
 *   node scripts/grant-tracking-permissions.mjs --apply    → grant
 *
 * Needs migration 20261108090000_field_tracking_photo_check (it creates the
 * two Permission rows). Safe to re-run.
 */

import { readFileSync } from "node:fs";

for (const line of readFileSync(new URL("../.env", import.meta.url), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  const v = m[2].trim().replace(/^["']|["']$/g, "");
  if (!process.env[m[1]]) process.env[m[1]] = v;
}

const apply = process.argv.includes("--apply");
const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();

try {
  const perms = await prisma.permission.findMany({ where: { code: { in: ["workforce.tracking.view", "workforce.tracking.manage"] } } });
  if (perms.length !== 2) {
    console.error("Tracking permissions not found — apply migration 20261108090000_field_tracking_photo_check first.");
    process.exitCode = 1;
  } else {
    const roles = await prisma.role.findMany({ where: { code: { in: ["company-admin", "hr-admin"] }, deletedAt: null }, select: { id: true, code: true, companyId: true } });
    let grants = 0;
    for (const role of roles) {
      for (const perm of perms) {
        const exists = await prisma.rolePermission.findFirst({ where: { roleId: role.id, permissionId: perm.id } });
        if (exists) continue;
        console.log(`${apply ? "grant" : "would grant"} ${perm.code} → role ${role.code} (#${role.id}, company ${role.companyId})`);
        if (apply) await prisma.rolePermission.create({ data: { roleId: role.id, permissionId: perm.id } });
        grants++;
      }
    }
    console.log(`\n${grants} grant(s) ${apply ? "made" : "to make — pass --apply"}.`);
  }
} finally {
  await prisma.$disconnect();
}
