/**
 * Grants the face enrollment permission to the roles that should have it,
 * for companies that already exist (new companies get it through
 * Superadmin › bootstrap-admin).
 *
 *   workforce.face.manage  review, approve and capture face photos (Workforce › Face Enrollment)
 *
 * It goes to every role coded company-admin or hr-admin. Give it to other
 * roles (e.g. a Branch HR role) in Admin › Roles.
 *
 *   node scripts/grant-face-permissions.mjs            → dry run
 *   node scripts/grant-face-permissions.mjs --apply    → grant
 *
 * Needs migration 20261110120000_face_enrollment (it creates the
 * Permission row). Safe to re-run.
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
  const perms = await prisma.permission.findMany({ where: { code: { in: ["workforce.face.manage"] } } });
  if (perms.length !== 1) {
    console.error("Permission workforce.face.manage not found — apply migration 20261110120000_face_enrollment first.");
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
