/**
 * Idempotent: ensure the seeded hr-admin login has its own linked Employee
 * record, so the ESS "My Profile" page (/api/workforce/my-profile) works
 * for it instead of returning "This login has no linked employee record".
 *
 * Context: this link was originally created by hand (see
 * docs/WORKLOG_2026-09-17.md) rather than by a repeatable script, and was
 * lost on a later DB reset/reseed (docs/WORKLOG_2026-09-25.md) — this
 * script exists so re-running it after any future reset restores the link
 * instead of relying on a manual step again. Safe to re-run: does nothing
 * if the login already has a linked Employee.
 *
 *   node scripts/link-hr-admin-employee.mjs
 *
 * Reads DATABASE_URL from .env itself, so no --env-file flag is needed.
 */

import { readFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";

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

// Distinctive, non-numeric code so it can never collide with a real hire's
// sequential EMP0xx code the way the original "EMP179" apparently did
// (that record is gone from the DB entirely, not just unlinked).
const EMPLOYEE_CODE = "ADMIN-HR";
const HR_ADMIN_EMAIL = "hr@hradmin.suki.hrms";

const prisma = new PrismaClient();

try {
  const user = await prisma.user.findFirst({
    where: { email: HR_ADMIN_EMAIL, deletedAt: null },
    select: { id: true, companyId: true, company: { select: { name: true } } },
  });
  if (!user) {
    throw new Error(`No active user found with email ${HR_ADMIN_EMAIL}.`);
  }
  console.log(`Found login #${user.id} (${HR_ADMIN_EMAIL}), company ${user.company?.name ?? user.companyId} (id ${user.companyId}).`);

  const alreadyLinked = await prisma.employee.findFirst({
    where: { userId: user.id, deletedAt: null },
    select: { id: true, employeeCode: true },
  });
  if (alreadyLinked) {
    console.log(`Already linked to Employee #${alreadyLinked.id} (${alreadyLinked.employeeCode}) — nothing to do.`);
    process.exit(0);
  }

  // The chosen code might already be taken by a real employee in some other
  // seed — fall back to a numbered variant rather than failing outright.
  let employeeCode = EMPLOYEE_CODE;
  for (let suffix = 2; await prisma.employee.findUnique({ where: { companyId_employeeCode: { companyId: user.companyId, employeeCode } }, select: { id: true } }); suffix++) {
    employeeCode = `${EMPLOYEE_CODE}-${suffix}`;
  }

  const employee = await prisma.employee.create({
    data: {
      companyId: user.companyId,
      userId: user.id,
      employeeCode,
      firstName: "HR",
      lastName: "Admin",
      status: "active",
      isActive: true,
    },
    select: { id: true, employeeCode: true },
  });

  console.log(`Created Employee #${employee.id} (${employee.employeeCode}) and linked it to login #${user.id}.`);
  console.log("No Job Profile (department/designation) was set — fill that in from the Employees module if wanted; the ESS profile page renders fine without it.");
} catch (error) {
  console.error("\nFailed:", error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
