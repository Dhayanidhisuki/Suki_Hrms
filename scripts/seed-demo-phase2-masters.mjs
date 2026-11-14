/**
 * Phase 2 gap-fill — the Masters rows no existing seed covers:
 *   JoiningApprovalMatrix, RecruitmentApprovalMatrix, ApprovalFlowSetting,
 *   InterviewProcess(+levels), JobDescriptionTag.
 *
 * SAFETY: refuses any DB not named "hrmsdemo". Idempotent — natural-key
 * lookups before every create.
 *   node scripts/seed-demo-phase2-masters.mjs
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

async function assertDemoDatabase() {
  const [{ db }] = await prisma.$queryRawUnsafe("SELECT DB_NAME() AS db");
  if (db !== "hrmsdemo") {
    console.error(`REFUSING TO RUN: connected to "${db}", not "hrmsdemo".`);
    process.exit(1);
  }
}

async function main() {
  await assertDemoDatabase();
  const company = await prisma.company.findUnique({ where: { code: "DEMO" } });
  const companyId = company.id;

  const emp = async (code) => prisma.employee.findUnique({ where: { companyId_employeeCode: { companyId, employeeCode: code } } });
  const manager = (await emp("DEMO001")) ?? (await prisma.employee.findFirst({ where: { companyId, userId: { not: null } } }));
  const hr = (await emp("DEMO002")) ?? manager;
  const hrAdminRole = await prisma.role.findUnique({ where: { companyId_code: { companyId, code: "hr-admin" } } });
  if (!manager || !hr) throw new Error("no demo employees yet — run employee seed first");

  // ── JoiningApprovalMatrix: a 2-level chain per designation level ──────────
  const levels = await prisma.designationLevel.findMany({ where: { deletedAt: null }, orderBy: { id: "asc" } });
  for (const [i, lv] of levels.entries()) {
    for (const [step, approver] of [
      [1, manager],
      [2, hr],
    ]) {
      const matrixCode = `JAM-${lv.levelCode}-${step}`.slice(0, 20);
      const found = await prisma.joiningApprovalMatrix.findFirst({ where: { matrixCode } });
      if (found) continue;
      await prisma.joiningApprovalMatrix.create({
        data: {
          matrixCode,
          designationLevelId: lv.id,
          approvalLevel: step,
          approverId: approver.id,
          approverRole: step === 1 ? "Reporting Manager" : "HR Admin",
          mandatory: true,
          sequence: step,
          escalationDays: 3,
        },
      });
      console.log(`joining matrix ${matrixCode} level ${step}`);
    }
  }

  // ── RecruitmentApprovalMatrix: Recruitment / Selection / Offer chains ─────
  const procChains = [
    { process: "Recruitment", steps: [["Role", hrAdminRole?.id], ["Employee", manager.id]] },
    { process: "Selection", steps: [["Employee", manager.id], ["Role", hrAdminRole?.id]] },
    { process: "Offer", steps: [["Role", hrAdminRole?.id], ["Employee", hr.id]] },
  ];
  for (const { process, steps } of procChains) {
    for (const [step, [type, approverId]] of steps.entries()) {
      const matrixCode = `RAM-${process.slice(0, 3).toUpperCase()}-${step + 1}`;
      const found = await prisma.recruitmentApprovalMatrix.findFirst({ where: { matrixCode } });
      if (found) continue;
      await prisma.recruitmentApprovalMatrix.create({
        data: {
          matrixCode,
          process,
          approvalLevel: step + 1,
          approverType: type,
          approverId: approverId ?? null,
          mandatory: true,
          sequence: step + 1,
          escalationDays: 2,
        },
      });
      console.log(`recruitment matrix ${matrixCode} (${type} -> ${approverId})`);
    }
  }

  // ── ApprovalFlowSetting: LIVE for every configured module ─────────────────
  const modules = await prisma.approvalChainConfig.findMany({ where: { companyId }, select: { module: true }, distinct: ["module"] });
  for (const { module } of modules) {
    await prisma.approvalFlowSetting.upsert({
      where: { companyId_module: { companyId, module } },
      update: { status: "LIVE" },
      create: { companyId, module, status: "LIVE" },
    });
    console.log(`flow setting LIVE: ${module}`);
  }

  // ── InterviewProcess + levels ──────────────────────────────────────────────
  const hrDept = await prisma.department.findFirst({ where: { code: "30" } });
  const prodDept = await prisma.department.findFirst({ where: { code: "40" } });
  const anyDesig = await prisma.designation.findFirst({ orderBy: { id: "asc" } });
  const intLevels = await prisma.interviewLevel.findMany({ where: { deletedAt: null }, orderBy: { sequenceNo: "asc" } });
  const intTypes = await prisma.interviewType.findMany({ where: { deletedAt: null } });
  const procs = [
    { code: "IP-HR-GEN", name: "Standard Hiring — HR / Staff", dept: hrDept, desig: anyDesig },
    { code: "IP-PROD", name: "Standard Hiring — Production", dept: prodDept, desig: anyDesig },
  ];
  for (const pd of procs) {
    if (!pd.dept || !pd.desig) continue;
    let proc = await prisma.interviewProcess.findFirst({ where: { processCode: pd.code } });
    if (!proc) {
      proc = await prisma.interviewProcess.create({
        data: { processCode: pd.code, processName: pd.name, departmentId: pd.dept.id, designationId: pd.desig.id, employmentType: "Permanent", status: "Active" },
      });
      console.log(`interview process ${pd.code}`);
    }
    let seq = 1;
    for (const lv of intLevels) {
      const found = await prisma.interviewProcessLevel.findFirst({ where: { processId: proc.id, interviewLevelId: lv.id } });
      if (found) continue;
      await prisma.interviewProcessLevel.create({
        data: { processId: proc.id, interviewLevelId: lv.id, interviewTypeId: lv.interviewTypeId ?? intTypes[0]?.id, sequence: seq, mandatory: true, weightage: 100 / Math.max(intLevels.length, 1) },
      });
      seq++;
    }
  }

  // ── EsiRateComponent: which salary components form the ESI wage base ───────
  const esiRate = await prisma.esiRate.findFirst({ where: { isActive: true } });
  if (esiRate) {
    for (const code of ["BASIC", "DA", "HRA", "CONVEYANCE"]) {
      const comp = await prisma.salaryComponent.findFirst({ where: { code } });
      if (!comp) continue;
      const found = await prisma.esiRateComponent.findFirst({ where: { esiRateId: esiRate.id, salaryComponentId: comp.id } });
      if (!found) {
        await prisma.esiRateComponent.create({ data: { esiRateId: esiRate.id, salaryComponentId: comp.id, calculationType: "percentage", value: 100 } });
        console.log(`esi wage component: ${code}`);
      }
    }
  }

  // ── JobDescriptionTag on existing JDs ──────────────────────────────────────
  const jds = await prisma.jobDescription.findMany({ select: { id: true } });
  const TAGSETS = [["full-time", "on-site"], ["team-leadership", "compliance"], ["shift-work", "safety"]];
  for (const [i, jd] of jds.entries()) {
    for (const tag of TAGSETS[i % TAGSETS.length]) {
      const found = await prisma.jobDescriptionTag.findFirst({ where: { jobDescriptionId: jd.id, tag } });
      if (!found) {
        await prisma.jobDescriptionTag.create({ data: { jobDescriptionId: jd.id, tag } });
        console.log(`jd tag: ${jd.id} -> ${tag}`);
      }
    }
  }

  console.log("Phase 2 gap-fill done.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
