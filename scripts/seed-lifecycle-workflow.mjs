/**
 * Workflow configuration for employee lifecycle actions (Employees >
 * Lifecycle > Transfer / Promotion / Designation Change), seeded for every
 * active company:
 *
 *   request types   EMP_TRANSFER / EMP_PROMOTION / EMP_DESIGNATION_CHANGE
 *                   (module CORE, handlerKeys employee.lifecycle.*)
 *   fallback matrix <TYPE>-DEFAULT, two levels:
 *     L1  POSITION SUBJECT_MANAGER_L1  — the affected employee's manager
 *     L2  ROLE     hr-admin            — HR countersign before apply
 *
 * Idempotent: re-running updates the request type in place and leaves an
 * existing matrix untouched (a matrix bound to live requests is never
 * edited — version it through PUT /api/platform/workflow/matrices/[id]).
 *
 *   node scripts/seed-lifecycle-workflow.mjs
 */

import { readFileSync } from "node:fs";

for (const line of readFileSync(new URL("../.env", import.meta.url), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  const v = m[2].trim().replace(/^["']|["']$/g, "");
  if (!process.env[m[1]]) process.env[m[1]] = v;
}

const { PrismaClient, Prisma } = await import("@prisma/client");
const prisma = new PrismaClient();

const TYPES = [
  { code: "EMP_TRANSFER", name: "Employee Transfer", handlerKey: "employee.lifecycle.transfer" },
  { code: "EMP_PROMOTION", name: "Employee Promotion", handlerKey: "employee.lifecycle.promotion" },
  { code: "EMP_DESIGNATION_CHANGE", name: "Designation Change", handlerKey: "employee.lifecycle.designation-change" },
];

try {
  const companies = await prisma.company.findMany({ where: { deletedAt: null }, select: { id: true, code: true } });
  console.log(`${companies.length} companies`);

  for (const company of companies) {
    for (const t of TYPES) {
      await prisma.workflowRequestType.upsert({
        where: { companyId_code: { companyId: company.id, code: t.code } },
        update: {
          name: t.name,
          moduleCode: "CORE",
          handlerKey: t.handlerKey,
          conditionFieldsUsed: "department,designation,grade",
          allowReturn: true,
          allowCancelAfterSubmit: true,
          allowBulkApproval: false,
          allowDelegation: true,
          autoApproveOnExhaustion: false,
          remarkMandatoryOnApprove: false,
          isActive: true,
        },
        create: {
          companyId: company.id,
          code: t.code,
          name: t.name,
          moduleCode: "CORE",
          handlerKey: t.handlerKey,
          conditionFieldsUsed: "department,designation,grade",
        },
      });

      const matrixCode = `${t.code}-DEFAULT`;
      const existing = await prisma.workflowMatrix.findFirst({
        where: { companyId: company.id, code: matrixCode },
        orderBy: { versionNo: "desc" },
      });
      if (existing) {
        console.log(`  ${company.code}: ${matrixCode} v${existing.versionNo} exists — left untouched`);
        continue;
      }
      const today = new Date();
      const m = await prisma.workflowMatrix.create({
        data: {
          companyId: company.id,
          code: matrixCode,
          name: `${t.name} — default (subject's manager, then HR)`,
          requestTypeCode: t.code,
          versionNo: 1,
          effectiveFrom: new Date(Date.UTC(today.getUTCFullYear(), 0, 1)),
          effectiveTo: null,
          isFallback: true,
          status: "Active",
        },
      });
      await prisma.workflowMatrixLine.createMany({
        data: [
          {
            matrixId: m.id, levelNo: 1, sequence: 1,
            approverType: "POSITION", approverRef: "SUBJECT_MANAGER_L1",
            mandatory: true, quorumRule: "ALL",
            escalationDays: new Prisma.Decimal("2.0"),
            escalationTargetType: "POSITION", escalationTargetRef: "APPROVER_MANAGER_L1",
            escalationMode: "ADD", maxEscalationHops: 2, skipIfSameAsRequester: true,
          },
          {
            matrixId: m.id, levelNo: 2, sequence: 1,
            approverType: "ROLE", approverRef: "hr-admin",
            mandatory: true, quorumRule: "ALL",
            escalationDays: new Prisma.Decimal("2.0"),
            escalationTargetType: "POSITION", escalationTargetRef: "APPROVER_MANAGER_L1",
            escalationMode: "ADD", maxEscalationHops: 2, skipIfSameAsRequester: true,
          },
        ],
      });
      console.log(`  ${company.code}: seeded ${t.code} + ${matrixCode}`);
    }
  }
} finally {
  await prisma.$disconnect();
}
