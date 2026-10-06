/**
 * Closes the remaining gaps from the final module sweep: Recruitment BGV +
 * Interview evaluation chain, Shift Rotation Plan, TDS declarations, PMS +
 * Double-Machine incentives, Leave Encashment, Document Management
 * (PlatformDocument), Announcement read receipts, GNR line items, Visitor
 * approval rule + watchlist.
 *
 * NOT covered: RecruitmentApplicant (the app's second, structurally
 * separate candidate model — seeding it doesn't fix the "two models" gap,
 * it would just add a disconnected row; left for whoever reconciles that),
 * DropdownMaster (app doesn't read it, confirmed cosmetic-only).
 *
 * SAFETY: refuses to run against anything but a database literally named
 * "hrmsdemo". Idempotent — skips a section if it already has rows.
 *
 *   node scripts/seed-demo-tier5-final-gaps.mjs
 */

import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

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

async function seedBgv() {
  const existing = await prisma.bgvStep.count();
  if (existing > 0) return console.log("BgvStep already exists — skipping BGV seed.");

  const steps = [];
  for (const [i, [code, name]] of [["ID", "Identity Verification"], ["ADDR", "Address Verification"], ["EDU", "Education Verification"], ["EMP", "Previous Employment Verification"]].entries()) {
    steps.push(await prisma.bgvStep.create({ data: { stepCode: code, stepName: name, sequence: i + 1 } }));
  }
  const candidate = await prisma.candidate.findFirst({ where: { applicationNo: { startsWith: "APP/2026/DEMO" } }, orderBy: { id: "desc" } });
  if (candidate) {
    await prisma.candidateBgv.create({ data: { candidateId: candidate.id, bgvStepId: steps[0].id, status: "Completed", outcome: "Clear", performedAt: new Date() } });
    await prisma.candidateBgv.create({ data: { candidateId: candidate.id, bgvStepId: steps[1].id, status: "In Progress" } });
  }
  console.log(`Seeded ${steps.length} BgvStep rows + 2 CandidateBgv records.`);
}

async function seedInterviewChain(companyId, employees) {
  const existing = await prisma.interviewType.count();
  if (existing > 0) return console.log("InterviewType already exists — skipping interview chain seed.");

  const type = await prisma.interviewType.create({ data: { typeCode: "TECH-L1", typeName: "Technical Round 1", mode: "Online" } });
  const level = await prisma.interviewLevel.create({ data: { levelCode: "L1", levelName: "Level 1 — Technical", sequenceNo: 1, interviewTypeId: type.id } });
  const criteria = await prisma.interviewCriteria.create({ data: { criteriaCode: "COMM", criteriaName: "Communication", category: "Communication", interviewTypeId: type.id, interviewLevelId: level.id, weightage: 50 } });
  const criteria2 = await prisma.interviewCriteria.create({ data: { criteriaCode: "TECH", criteriaName: "Technical Knowledge", category: "Technical", interviewTypeId: type.id, interviewLevelId: level.id, weightage: 50 } });
  await prisma.interviewPanel.create({ data: { panelCode: "PANEL-1", interviewLevelId: level.id, interviewTypeId: type.id, eligibleInterviewerId: employees[0].id } });

  const candidate = await prisma.candidate.findFirst({ where: { email: "sneha.demo@example.com" } }); // seeded at INTERVIEW_SCHEDULED
  if (candidate) {
    const schedule = await prisma.interviewSchedule.create({
      data: { candidateId: candidate.id, interviewLevelId: level.id, interviewTypeId: type.id, interviewerId: employees[0].id, scheduledDate: new Date("2026-10-12"), startTime: "11:00", mode: "Online", status: "Completed" },
    });
    await prisma.interviewEvaluation.create({ data: { scheduleId: schedule.id, criteriaId: criteria.id, score: 8, maxScore: 10, submittedById: employees[0].id, submittedAt: new Date() } });
    await prisma.interviewEvaluation.create({ data: { scheduleId: schedule.id, criteriaId: criteria2.id, score: 7, maxScore: 10, submittedById: employees[0].id, submittedAt: new Date() } });
    await prisma.interviewEvaluationSummary.create({ data: { scheduleId: schedule.id, totalScore: 15, weightedScore: 75, result: "Pass", recommendation: "Next Level" } });
  }
  console.log("Seeded interview type/level/criteria/panel + 1 completed schedule with evaluation + summary.");
}

async function seedShiftRotation() {
  const existing = await prisma.shiftRotationPlan.count();
  if (existing > 0) return console.log("ShiftRotationPlan already exists — skipping.");
  const shift = await prisma.shiftMaster.findFirst({ where: { code: "DEMO-GEN" } });
  const plan = await prisma.shiftRotationPlan.create({ data: { code: "ROT-STD", name: "Standard Weekly Rotation", anchorDate: new Date("2026-01-05") } });
  await prisma.shiftRotationSlot.create({ data: { shiftRotationPlanId: plan.id, sequenceOrder: 0, shiftMasterId: shift.id } });
  console.log("Seeded 1 ShiftRotationPlan + 1 slot (single-shift rotation — demo has only one shift).");
}

async function seedTdsAndIncentives(companyId, employees) {
  const tdsExisting = await prisma.tdsInvestmentDeclaration.count({ where: { companyId } });
  if (tdsExisting === 0) {
    await prisma.tdsInvestmentDeclaration.create({ data: { employeeId: employees[2].id, companyId, financialYear: 2026, regime: "OLD", section80C: 120000, section80D: 15000, status: "pending_hr" } });
    await prisma.tdsInvestmentDeclaration.create({ data: { employeeId: employees[3].id, companyId, financialYear: 2026, regime: "NEW", status: "approved", approvedAt: new Date() } });
    console.log("Seeded 2 TdsInvestmentDeclaration rows (pending_hr / approved).");
  } else console.log("TdsInvestmentDeclaration already exists — skipping.");

  const pmsExisting = await prisma.pmsIncentive.count({ where: { employeeId: { in: employees.map((e) => e.id) } } });
  if (pmsExisting === 0) {
    await prisma.pmsIncentive.create({ data: { employeeId: employees[4].id, year: 2026, month: 9, companyPercent: 5, managerPercent: 3, totalPercent: 8, companyAmount: 1500, individualAmount: 900, overallAmount: 2400 } });
    console.log("Seeded 1 PmsIncentive row.");
  } else console.log("PmsIncentive already exists — skipping.");

  const dmExisting = await prisma.doubleMachineEntry.count({ where: { employeeId: { in: employees.map((e) => e.id) } } });
  if (dmExisting === 0) {
    await prisma.doubleMachineEntry.create({ data: { employeeId: employees[9].id, date: new Date("2026-09-15"), machine1: "M-101", machine2: "M-102", numMachines: 2, workingHours: 8, incentiveRate: 50, calculatedIncentive: 400, status: "APPROVED", approvedAt: new Date() } });
    await prisma.doubleMachineEntry.create({ data: { employeeId: employees[10].id, date: new Date("2026-09-16"), machine1: "M-103", numMachines: 1, workingHours: 8, incentiveRate: 50, calculatedIncentive: 400, status: "PENDING" } });
    console.log("Seeded 2 DoubleMachineEntry rows (1 approved, 1 pending).");
  } else console.log("DoubleMachineEntry already exists — skipping.");

  const encashExisting = await prisma.leaveEncashmentRequest.count({ where: { companyId } });
  if (encashExisting === 0) {
    const el = await prisma.leaveMaster.findFirst({ where: { code: "EL" } });
    await prisma.leaveEncashmentRequest.create({ data: { companyId, employeeId: employees[5].id, leaveMasterId: el.id, leaveYear: "FY2026-27", daysRequested: 5, status: "SUBMITTED" } });
    console.log("Seeded 1 LeaveEncashmentRequest.");
  } else console.log("LeaveEncashmentRequest already exists — skipping.");
}

async function seedDocumentManagement(companyId, employees, adminUserId) {
  const existing = await prisma.platformDocumentType.count({ where: { companyId } });
  if (existing > 0) return console.log("PlatformDocumentType already exists — skipping document management seed.");

  const docType = await prisma.platformDocumentType.create({
    data: { companyId, code: "AADHAAR_CARD", name: "Aadhaar Card", category: "IDENTITY", appliesToEntity: "EMPLOYEE", mandatoryFlag: true },
  });
  const fakeContent = `demo-document-${employees[0].employeeCode}`;
  const hash = createHash("sha256").update(fakeContent).digest("hex");
  await prisma.platformDocument.create({
    data: {
      companyId, documentTypeId: docType.id, ownerEntityType: "EMPLOYEE", ownerEntityId: employees[0].id,
      documentRef: `DOC/2026-27/0001`, storageKey: `demo/${employees[0].employeeCode}/aadhaar.pdf`,
      originalFileName: "aadhaar.pdf", mimeType: "application/pdf", fileSizeBytes: 102400, sha256Hash: hash,
      verificationStatus: "Verified", verifiedByUserId: adminUserId, verifiedAt: new Date(),
    },
  });
  console.log("Seeded 1 PlatformDocumentType + 1 verified PlatformDocument.");
}

async function seedAnnouncementReads(employees) {
  const existing = await prisma.announcementRead.count();
  if (existing > 0) return console.log("AnnouncementRead already exists — skipping.");
  const announcements = await prisma.announcement.findMany({ take: 1 });
  if (announcements.length === 0) return console.log("No Announcement rows found — skipping read receipts.");
  for (const emp of employees.slice(0, 3)) {
    await prisma.announcementRead.create({ data: { announcementId: announcements[0].id, employeeId: emp.id } });
  }
  console.log("Seeded 3 AnnouncementRead receipts.");
}

async function seedGnrLineItems() {
  const existing = await prisma.gNRLineItem.count();
  if (existing > 0) return console.log("GNRLineItem already exists — skipping.");
  const gnrs = await prisma.gateNumberRegister.findMany();
  for (const gnr of gnrs) {
    await prisma.gNRLineItem.create({ data: { gnrId: gnr.id, materialDescription: "Steel sheets — 2mm", itemCode: "ITEM-001", quantity: 50, unit: "PCS", returnable: false } });
  }
  console.log(`Seeded ${gnrs.length} GNRLineItem rows.`);
}

async function seedVisitorMasters(companyId, employees) {
  const ruleExisting = await prisma.visitorApprovalRule.count({ where: { companyId } });
  if (ruleExisting === 0) {
    await prisma.visitorApprovalRule.create({ data: { companyId, approverEmpId: employees[0].id } });
    console.log("Seeded 1 VisitorApprovalRule.");
  } else console.log("VisitorApprovalRule already exists — skipping.");

  const watchExisting = await prisma.visitorWatchlist.count({ where: { companyId } });
  if (watchExisting === 0) {
    await prisma.visitorWatchlist.create({ data: { companyId, visitorName: "Blocked Visitor Demo", mobileNo: "9999999999", reason: "Security incident on a previous visit (demo entry)." } });
    console.log("Seeded 1 VisitorWatchlist entry.");
  } else console.log("VisitorWatchlist already exists — skipping.");
}

async function main() {
  await assertDemoDatabase();
  const company = await prisma.company.findUnique({ where: { code: "DEMO" } });
  if (!company) { console.error('No "DEMO" company found.'); process.exit(1); }
  const admin = await prisma.user.findUnique({ where: { email: "admin@demo.suki.hrms" } });
  const employees = await prisma.employee.findMany({ where: { companyId: company.id }, orderBy: { id: "asc" } });

  await seedBgv();
  await seedInterviewChain(company.id, employees);
  await seedShiftRotation();
  await seedTdsAndIncentives(company.id, employees);
  await seedDocumentManagement(company.id, employees, admin.id);
  await seedAnnouncementReads(employees);
  await seedGnrLineItems();
  await seedVisitorMasters(company.id, employees);

  console.log("Done.");
}

main()
  .catch((err) => { console.error(err); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
