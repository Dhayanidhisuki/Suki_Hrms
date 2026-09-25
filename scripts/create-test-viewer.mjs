/**
 * One-off: create a single test hr-viewer login for manual/automated
 * verification of the read-only Masters UI. Does NOT touch any existing
 * user — creates (or repairs, if re-run) exactly one new row, scoped to
 * whichever company the existing admin/hr-admin login belongs to.
 *
 *   TEST_VIEWER_PASSWORD='...' node scripts/create-test-viewer.mjs
 *
 * Reads DATABASE_URL from .env itself, so no --env-file flag is needed.
 * The password is NOT hardcoded here — pass it via TEST_VIEWER_PASSWORD
 * (falls back to a random one, printed once, if omitted) so this file is
 * safe to commit.
 */

import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

try {
  for (const line of readFileSync(new URL("../.env", import.meta.url), "utf8").split("\n")) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (!match) continue;
    const value = match[2].trim().replace(/^["']|["']$/g, "");
    if (!process.env[match[1]]) process.env[match[1]] = value;
  }
} catch {
  console.warn("No .env found next to the project root — relying on the ambient environment.");
}

const EMAIL = "test-viewer@suki.hrms";
const generatedPassword = randomBytes(9).toString("base64url"); // only used if TEST_VIEWER_PASSWORD isn't set
const PASSWORD = process.env.TEST_VIEWER_PASSWORD || generatedPassword;
const prisma = new PrismaClient();

try {
  // Find the company via the known hr-admin login rather than hardcoding a
  // companyId — keeps this script correct if run against a different seeded company.
  const hrAdminUser = await prisma.user.findFirst({
    where: { email: { contains: "hradmin" }, deletedAt: null },
    select: { companyId: true, company: { select: { name: true } } },
  });
  if (!hrAdminUser?.companyId) {
    throw new Error('Could not find an existing hr-admin-style user to determine the target companyId. Pass one explicitly if this fails.');
  }
  const companyId = hrAdminUser.companyId;
  console.log(`Target company: ${hrAdminUser.company?.name ?? "(unknown name)"} (id ${companyId})`);

  const viewerRole = await prisma.role.findUnique({
    where: { companyId_code: { companyId, code: "hr-viewer" } },
    select: { id: true, name: true },
  });
  if (!viewerRole) {
    throw new Error(`No "hr-viewer" role seeded for company ${companyId} — run bootstrap-admin for this company first.`);
  }
  console.log(`hr-viewer role id: ${viewerRole.id} (${viewerRole.name})`);

  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  const existing = await prisma.user.findUnique({ where: { email: EMAIL } });

  const user = existing
    ? await prisma.user.update({
        where: { id: existing.id },
        data: { companyId, roleId: viewerRole.id, isActive: true, deletedAt: null, passwordHash },
        select: { id: true, email: true },
      })
    : await prisma.user.create({
        data: { email: EMAIL, passwordHash, companyId, roleId: viewerRole.id, isActive: true },
        select: { id: true, email: true },
      });

  console.log(`\n${existing ? "Repaired" : "Created"} user #${user.id} ${user.email} — sign in with ${EMAIL} / ${PASSWORD}`);
  console.log(`Role: hr-viewer (id ${viewerRole.id}), company id ${companyId}`);
} catch (error) {
  console.error("\nFailed:", error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
