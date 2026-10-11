/**
 * Seeds the "security" role — the gate operator login for the Security Desk.
 * Holds exactly two grants: visitor.gate.checkin + visitor.gate.checkout
 * (which is what the scan/verify/photo/mini-pass endpoints require). Run:
 *   node scripts/seed-security-desk-role.mjs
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

const GRANTS = ["visitor.gate.view", "visitor.gate.checkin", "visitor.gate.checkout", "visitor.gate.export"];

try {
  const companies = await prisma.company.findMany({ where: { deletedAt: null }, select: { id: true, code: true } });

  for (const company of companies) {
    const role = await prisma.role.upsert({
      where: { companyId_code: { companyId: company.id, code: "security" } },
      update: { name: "Security", isActive: true },
      create: { companyId: company.id, code: "security", name: "Security", description: "Gate security desk — QR scan check-in/check-out only" },
    });

    for (const code of GRANTS) {
      const perm = await prisma.permission.findUnique({ where: { code } });
      if (!perm) {
        console.warn(`  ! permission ${code} missing — run seed-visitor-permissions.mjs first`);
        continue;
      }
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: perm.id } },
        update: {},
        create: { roleId: role.id, permissionId: perm.id },
      });
    }
    console.log(`${company.code}: security role ready (${GRANTS.length} grants)`);
  }
} finally {
  await prisma.$disconnect();
}
