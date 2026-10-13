/**
 * Seeds the "security-lead" role — the all-gates Security login. Same grants
 * as a gate "security" login (view / check-in / check-out / export) but NOT
 * tied to one gate: it sees every gate on the Security Dashboard and can scan
 * any pass at any gate. Run (after seed-visitor-permissions.mjs):
 *   node scripts/seed-security-lead-role.mjs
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
      where: { companyId_code: { companyId: company.id, code: "security-lead" } },
      update: { name: "Security Lead", isActive: true },
      create: {
        companyId: company.id,
        code: "security-lead",
        name: "Security Lead",
        description: "Security lead — all gates: dashboard across every gate, scan any pass at any gate",
      },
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
    console.log(`${company.code}: security-lead role ready (${GRANTS.length} grants)`);
  }
} finally {
  await prisma.$disconnect();
}
