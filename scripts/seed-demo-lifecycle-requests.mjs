/**
 * Raises real WorkflowRequest rows (via the actual engine — createDraft +
 * submit, not raw inserts, so WorkflowSlot rows exist and the Approvals
 * inbox actually finds them) for the three Employee-lifecycle types:
 * EMP_PROMOTION, EMP_TRANSFER, EMP_DESIGNATION_CHANGE. Needs
 * scripts/seed-lifecycle-workflow.mjs to have been run first (request
 * types + fallback matrix).
 *
 * Must run via tsx — see seed-demo-payroll-run.mjs's header for why plain
 * node can't reliably import this project's "@/" aliased .ts files.
 *
 * SAFETY: refuses to run against anything but a database literally named
 * "hrmsdemo". Idempotent — skips a type if a DEMO request of that type
 * already exists.
 *
 *   npx tsx scripts/seed-demo-lifecycle-requests.mjs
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

async function assertDemoDatabase() {
  const [{ db }] = await prisma.$queryRawUnsafe("SELECT DB_NAME() AS db");
  if (db !== "hrmsdemo") {
    console.error(`REFUSING TO RUN: connected to database "${db}", not "hrmsdemo". Check DATABASE_URL.`);
    process.exit(1);
  }
  console.log(`Connected to "${db}" — confirmed safe to seed.`);
}

async function main() {
  await assertDemoDatabase();
  const company = await prisma.company.findUnique({ where: { code: "DEMO" } });
  if (!company) { console.error('No "DEMO" company found.'); process.exit(1); }

  const existingTypes = new Set((await prisma.workflowRequest.findMany({ where: { companyId: company.id }, select: { requestTypeCode: true } })).map((r) => r.requestTypeCode));

  const employees = await prisma.employee.findMany({ where: { companyId: company.id }, orderBy: { id: "asc" } });
  const requester = employees[0]; // DEMO001, the seeded manager — plausible requester
  const grade = await prisma.grade.findFirst({ where: { code: "GM1" } });
  const designation = await prisma.designation.findFirst({ where: { code: "115" } }); // GENERAL MANAGER
  const dept = await prisma.department.findFirst({ where: { code: "300" } }); // IT & SYSTEM

  const { createDraft, submit } = await import("../src/lib/platform/workflow/engine.ts");
  const actor = { userId: null, employeeId: requester.id, source: "system", ipAddress: null };

  const PLAN = [
    {
      code: "EMP_PROMOTION", subject: employees[9], title: "Promotion request",
      payload: { designationId: designation?.id, gradeId: grade?.id, effectiveFrom: "2026-11-01", changeReference: "Annual review 2026", remarks: "Consistently exceeded targets this cycle." },
    },
    {
      code: "EMP_TRANSFER", subject: employees[10], title: "Transfer request",
      payload: { departmentId: dept?.id, effectiveFrom: "2026-11-01", changeReference: "Business need", remarks: "IT team is understaffed after recent attrition." },
    },
    {
      code: "EMP_DESIGNATION_CHANGE", subject: employees[11], title: "Designation change request",
      payload: { designationId: designation?.id, effectiveFrom: "2026-11-01", changeReference: "Role realignment", remarks: "Title better reflects current responsibilities." },
    },
  ];

  for (const p of PLAN) {
    if (existingTypes.has(p.code)) { console.log(`${p.code} already has a request — skipping.`); continue; }
    const draft = await createDraft({
      companyId: company.id, requestTypeCode: p.code, sourceEntityType: "EMPLOYEE", sourceEntityId: p.subject.id,
      title: `${p.title} — ${p.subject.employeeCode}`, requesterEmpId: requester.id, subjectEmpId: p.subject.id,
      payload: p.payload, actor,
    });
    const submitted = await submit(company.id, draft.id, actor);
    console.log(`${p.code}: ${submitted.requestNo} for ${p.subject.employeeCode}, status ${submitted.currentStatus}`);
  }

  console.log("Done.");
}

main()
  .catch((err) => { console.error(err); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
