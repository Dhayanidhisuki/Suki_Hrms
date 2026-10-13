/**
 * Learning & Development — tier 6 depth pass. Populates the masters and
 * workflow tables that are still empty for company 1 after
 * seed-demo-learning-depth.mjs (TrainingProgram/Schedule/Budget, Induction,
 * Certificate, Skill/Competency catalogue + employee levels, IDP, Nomination/
 * Attendance/Feedback, Cost items) and seed-demo-recruitment-learning-visitor.mjs
 * (the base TrainingProgram + TrainingSchedule + 4 nominations).
 *
 * Target models (all empty for companyId=1 before this script runs):
 *   Trainer, TrainingVenue, TrainingMentor, TrainingMethod, TrainingResource,
 *   TrainingProvider, CertificationMaster, TrainingPlan, TrainingPlanLine,
 *   MonthlyTrainingPlan, MonthlyTrainingPlanLine, TrainingNeedRequest,
 *   TrainingHistory, QuestionBankGroup, QuestionBank, Assessment,
 *   AssessmentAttempt, TrainingEffectiveness, TrainingPolicy, OjtAssignment,
 *   TrainingChecklist, SkillRequirement, TrainingDocument, ExternalTraining,
 *   ExternalTrainingParticipant, CompetencyRequirement
 *
 * Reuses real company-1 data already in the DB: the 24 employees, the
 * TrainingProgram ("Workplace Safety Induction", id varies) + TrainingSchedule
 * seeded earlier, the Competency ("People Leadership") + Skill ("Advanced
 * Excel") + 4 SkillLevel bands from seed-demo-learning-depth.mjs, and
 * department/designation ids from JobInfo. No new parallel masters are
 * invented where a real one already exists.
 *
 * SAFETY: refuses to run against anything but a database literally named
 * "hrmsdemo". Idempotent — skips a section if it already has rows.
 *
 *   node scripts/seed-demo-tier6-learning-depth.mjs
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

// ── Masters ──────────────────────────────────────────────────────────────

async function seedTrainers(companyId, employees) {
  const existing = await prisma.trainer.count({ where: { companyId } });
  if (existing > 0) return console.log("Trainer already exists — skipping.");

  await prisma.trainer.create({
    data: {
      companyId, name: "Rohit Mehta", email: "rohit.mehta@sukihrms-training.example.com", phone: "9876500011",
      isExternal: false, employeeId: employees[2].id, expertise: "Workplace Safety, Compliance", rating: 4.5, experienceYears: 8,
    },
  });
  await prisma.trainer.create({
    data: {
      companyId, name: "Priya Nair", isExternal: true, vendor: "SafeWork Consultants",
      email: "priya.nair@safeworkconsultants.example.com", phone: "9876500022",
      commercialRate: 15000, contractDetails: "Per-session fee, travel extra.",
      expertise: "Behavioural Safety, First Aid", certifications: "NEBOSH IGC", rating: 4.8, experienceYears: 12,
    },
  });
  console.log("Seeded 2 Trainer rows (1 internal, 1 external).");
}

async function seedVenues(companyId) {
  const existing = await prisma.trainingVenue.count({ where: { companyId } });
  if (existing > 0) return console.log("TrainingVenue already exists — skipping.");

  await prisma.trainingVenue.create({
    data: { companyId, name: "Conference Hall A", capacity: 40, location: "Head Office", floor: "2nd Floor", building: "Main Building", equipment: "Projector, Mic, Whiteboard" },
  });
  await prisma.trainingVenue.create({
    data: { companyId, name: "Training Room B", capacity: 15, location: "Head Office", floor: "1st Floor", building: "Annex", equipment: "TV Screen, Laptop" },
  });
  console.log("Seeded 2 TrainingVenue rows.");
}

async function seedMentors(companyId, employees) {
  const existing = await prisma.trainingMentor.count({ where: { companyId } });
  if (existing > 0) return console.log("TrainingMentor already exists — skipping.");

  await prisma.trainingMentor.create({
    data: {
      companyId, employeeId: employees[3].id, name: "Anita Desai", role: "Coach",
      expertise: "Safety Compliance, SOP Adherence", assignedToIds: JSON.stringify([employees[16].id, employees[17].id]),
      startDate: new Date("2026-10-01"), expectedOutcome: "Faster induction ramp-up for new joiners.",
    },
  });
  console.log("Seeded 1 TrainingMentor row.");
}

async function seedMethods(companyId) {
  const existing = await prisma.trainingMethod.count({ where: { companyId } });
  if (existing > 0) return console.log("TrainingMethod already exists — skipping.");

  await prisma.trainingMethod.create({ data: { companyId, code: "CLSRM", name: "Classroom", delivery: "INTERNAL", mode: "OFFLINE", description: "In-person instructor-led session." } });
  await prisma.trainingMethod.create({ data: { companyId, code: "ONLN", name: "Online Live", delivery: "INTERNAL", mode: "ONLINE", description: "Virtual instructor-led session." } });
  await prisma.trainingMethod.create({ data: { companyId, code: "EXT-WKSHP", name: "External Workshop", delivery: "EXTERNAL", mode: "OFFLINE", description: "Vendor-run workshop off-site." } });
  console.log("Seeded 3 TrainingMethod rows.");
}

async function seedResources(companyId, venues) {
  const existing = await prisma.trainingResource.count({ where: { companyId } });
  if (existing > 0) return console.log("TrainingResource already exists — skipping.");

  await prisma.trainingResource.create({ data: { companyId, name: "Projector #1", resourceType: "PROJECTOR", venueId: venues[0]?.id, serialNumber: "PRJ-2024-01", status: "AVAILABLE" } });
  await prisma.trainingResource.create({ data: { companyId, name: "Training Laptop Set", resourceType: "LAPTOP", venueId: venues[1]?.id, quantity: 5, status: "AVAILABLE" } });
  console.log("Seeded 2 TrainingResource rows.");
}

async function seedProviders(companyId) {
  const existing = await prisma.trainingProvider.count({ where: { companyId } });
  if (existing > 0) return console.log("TrainingProvider already exists — skipping.");

  const provider = await prisma.trainingProvider.create({
    data: {
      companyId, name: "SafeWork Consultants", contactName: "Priya Nair", email: "contact@safeworkconsultants.example.com",
      phone: "9876500022", website: "https://safeworkconsultants.example.com", categories: "Safety, Compliance, First Aid", rating: 4.8,
    },
  });
  await prisma.trainingProvider.create({
    data: { companyId, name: "LeadForward Academy", contactName: "Karan Shah", email: "hello@leadforwardacademy.example.com", phone: "9876500033", categories: "Leadership, Soft Skills", rating: 4.3 },
  });
  console.log("Seeded 2 TrainingProvider rows.");
  return provider;
}

async function seedCertificationMasters(companyId) {
  const existing = await prisma.certificationMaster.count({ where: { companyId } });
  if (existing > 0) return console.log("CertificationMaster already exists — skipping.");

  await prisma.certificationMaster.create({
    data: { companyId, name: "Workplace Safety Certification", issuingBody: "SafeWork Consultants", validityMonths: 24, category: "Compliance", isMandatory: true, description: "Mandatory safety induction certificate." },
  });
  await prisma.certificationMaster.create({
    data: { companyId, name: "First Aid Certification", issuingBody: "Red Cross", validityMonths: 12, category: "Compliance", isMandatory: false },
  });
  console.log("Seeded 2 CertificationMaster rows.");
}

// ── Plans ────────────────────────────────────────────────────────────────

async function seedTrainingPlan(companyId, program, trainers, departmentId, competency) {
  const existing = await prisma.trainingPlan.count({ where: { companyId } });
  if (existing > 0) {
    console.log("TrainingPlan already exists — skipping.");
    return prisma.trainingPlan.findFirst({ where: { companyId } });
  }

  const plan = await prisma.trainingPlan.create({
    data: {
      companyId, year: "2026-27", departmentId, title: "Annual Training Plan 2026-27",
      status: "APPROVED", totalEstimatedCost: 45000, totalApprovedBudget: 50000, currentStageOrder: 5, approvedAt: new Date("2026-09-15"),
    },
  });

  await prisma.trainingPlanLine.create({
    data: {
      companyId, trainingPlanId: plan.id, competencyId: competency?.id, plannedMonth: 10, trainingProgramId: program.id,
      trainerId: trainers[0]?.id, trainingMethod: "Classroom", duration: 3, durationUnit: "HOURS", participantCount: 4,
      estimatedCost: 15000, approvedAmount: 15000, priority: "HIGH", isMandatory: true, expectedOutcome: "100% safety induction coverage for new joiners.",
      status: "APPROVED", traineeCategory: "NEW_JOINERS", trainerType: "INTERNAL", schedulePeriod: "MONTHLY", monthFrom: 10, monthTo: 10,
    },
  });
  await prisma.trainingPlanLine.create({
    data: {
      companyId, trainingPlanId: plan.id, competencyId: competency?.id, plannedMonth: 12, trainingProgramId: program.id,
      trainerId: trainers[1]?.id, trainingMethod: "External Workshop", duration: 8, durationUnit: "HOURS", participantCount: 6,
      estimatedCost: 30000, priority: "MEDIUM", isMandatory: false, expectedOutcome: "Leadership readiness for next-level roles.",
      status: "DRAFT", traineeCategory: "MANAGERS", mentorType: "EXTERNAL", externalMentorName: "Karan Shah", trainerType: "EXTERNAL",
      schedulePeriod: "QUARTERLY", monthFrom: 11, monthTo: 12, remarks: "Pending budget sign-off.",
    },
  });
  console.log("Seeded 1 TrainingPlan + 2 TrainingPlanLine rows.");
  return plan;
}

async function seedMonthlyPlan(companyId, plan, program, trainers, venues, departmentId) {
  const existing = await prisma.monthlyTrainingPlan.count({ where: { companyId } });
  if (existing > 0) return console.log("MonthlyTrainingPlan already exists — skipping.");

  const monthlyPlan = await prisma.monthlyTrainingPlan.create({
    data: { companyId, trainingPlanId: plan?.id, year: 2026, month: 10, departmentId, status: "APPROVED", approvedAt: new Date("2026-09-20") },
  });

  await prisma.monthlyTrainingPlanLine.create({
    data: {
      companyId, monthlyPlanId: monthlyPlan.id, trainingProgramId: program.id, departmentId, employeeGroup: "New Joiners",
      participantCount: 4, trainerId: trainers[0]?.id, plannedDate: new Date("2026-10-18"), duration: 3, durationUnit: "HOURS",
      venueId: venues[0]?.id, method: "Classroom", budget: 15000, estimatedCost: 15000, status: "PLANNED",
    },
  });
  console.log("Seeded 1 MonthlyTrainingPlan + 1 MonthlyTrainingPlanLine row.");
}

// ── Needs & history ──────────────────────────────────────────────────────

async function seedTrainingNeeds(companyId, employees, competency, skill, levels, program) {
  const existing = await prisma.trainingNeedRequest.count({ where: { companyId } });
  if (existing > 0) return console.log("TrainingNeedRequest already exists — skipping.");

  await prisma.trainingNeedRequest.create({
    data: {
      companyId, employeeId: employees[4].id, competencyId: competency?.id, trainingProgramId: program.id,
      source: "SKILL_GAP", reason: "Skill matrix shows a gap vs the required leadership level.", priority: "HIGH",
      status: "APPROVED", currentStageOrder: 2, approvedAt: new Date("2026-09-25"), tnaYear: 2026, category: "Behavioural",
      skillId: skill?.id, currentLevelId: levels[0]?.id, requiredLevelId: levels[2]?.id, gapLevel: "HIGH",
      businessImpact: "Delays team decision-making on the floor.", isMandatory: false, proposedMethod: "External Workshop",
      proposedTrainer: "Karan Shah", targetDate: new Date("2026-12-15"), estimatedCost: 12000,
    },
  });
  await prisma.trainingNeedRequest.create({
    data: {
      companyId, employeeId: employees[5].id, source: "MANAGER", reason: "Manager flagged need for refresher on safety SOPs.",
      priority: "MEDIUM", status: "SUBMITTED", currentStageOrder: 1, tnaYear: 2026, category: "Compliance",
      isMandatory: true, proposedMethod: "Classroom", targetDate: new Date("2026-11-01"), estimatedCost: 3000,
      managerRemarks: "Please prioritize before year-end audit.",
    },
  });
  console.log("Seeded 2 TrainingNeedRequest rows.");
}

async function seedTrainingHistory(companyId, employees, program, schedule, competency, trainers, venues) {
  const existing = await prisma.trainingHistory.count({ where: { companyId } });
  if (existing > 0) return console.log("TrainingHistory already exists — skipping.");

  await prisma.trainingHistory.create({
    data: {
      companyId, employeeId: employees[1].id, trainingScheduleId: schedule.id, trainingProgramId: program.id,
      programName: program.name, competencyId: competency?.id, scheduledDate: schedule.scheduledDate, method: "Classroom",
      attendanceStatus: "PRESENT", attendancePercent: 100, score: 85, result: "PASS", certificateNumber: `CERT-${program.id}-0001`,
      certifiedDate: new Date("2026-10-15"), trainerId: trainers[0]?.id, venueId: venues[0]?.id, duration: 3, cost: 15000,
      effectivenessRating: "GOOD", status: "COMPLETED",
    },
  });
  await prisma.trainingHistory.create({
    data: {
      companyId, employeeId: employees[2].id, trainingScheduleId: schedule.id, trainingProgramId: program.id,
      programName: program.name, competencyId: competency?.id, scheduledDate: schedule.scheduledDate, method: "Classroom",
      attendanceStatus: "LATE", attendancePercent: 60, score: 55, result: "FAIL", trainerId: trainers[0]?.id,
      venueId: venues[0]?.id, duration: 3, cost: 15000, effectivenessRating: "AVERAGE", status: "COMPLETED",
    },
  });
  console.log("Seeded 2 TrainingHistory rows.");
}

// ── Assessments ──────────────────────────────────────────────────────────

async function seedQuestionBank(companyId, competency, program) {
  const existing = await prisma.questionBankGroup.count({ where: { companyId } });
  if (existing > 0) {
    console.log("QuestionBankGroup already exists — skipping.");
    return { group: await prisma.questionBankGroup.findFirst({ where: { companyId } }), questions: await prisma.questionBank.findMany({ where: { companyId } }) };
  }

  const group = await prisma.questionBankGroup.create({
    data: {
      companyId, name: "Workplace Safety — Post Training", description: "Post-training knowledge check for the safety induction program.",
      passMark: 70, durationMinutes: 15, randomQuestions: false, negativeMarking: false, competencyId: competency?.id, trainingProgramId: program.id,
    },
  });

  const q1 = await prisma.questionBank.create({
    data: {
      companyId, groupId: group.id, question: "What is the first step when you notice a safety hazard on the floor?",
      questionType: "MCQ", options: JSON.stringify(["Ignore it", "Report it to the supervisor immediately", "Fix it yourself without training", "Wait for someone else to notice"]),
      correctAnswer: "Report it to the supervisor immediately", maxScore: 2, difficulty: "EASY", category: "Safety", topic: "Hazard Reporting",
    },
  });
  const q2 = await prisma.questionBank.create({
    data: {
      companyId, groupId: group.id, question: "Personal Protective Equipment (PPE) is optional in high-risk zones.",
      questionType: "TRUE_FALSE", options: JSON.stringify(["True", "False"]), correctAnswer: "False", maxScore: 1, difficulty: "EASY", category: "Safety", topic: "PPE",
    },
  });
  const q3 = await prisma.questionBank.create({
    data: {
      companyId, groupId: group.id, question: "Describe the correct procedure for evacuating the building during a fire drill.",
      questionType: "SHORT_ANSWER", maxScore: 3, difficulty: "MEDIUM", category: "Safety", topic: "Emergency Response",
      explanation: "Should mention: stop work, use nearest marked exit, assemble at muster point, do not use lifts.",
    },
  });
  console.log("Seeded 1 QuestionBankGroup + 3 QuestionBank rows.");
  return { group, questions: [q1, q2, q3] };
}

async function seedAssessments(companyId, program, schedule, employees, questions) {
  const existing = await prisma.assessment.count({ where: { companyId } });
  if (existing > 0) return console.log("Assessment already exists — skipping.");

  const assessment = await prisma.assessment.create({
    data: {
      companyId, trainingProgramId: program.id, trainingScheduleId: schedule.id, title: "Workplace Safety — Post-Training Assessment",
      description: "Mandatory knowledge check after the safety induction session.", assessmentType: "POST", passingScore: 70,
      durationMinutes: 15, maxAttempts: 2, questionIds: JSON.stringify(questions.map((q) => q.id)),
    },
  });

  await prisma.assessmentAttempt.create({
    data: {
      companyId, assessmentId: assessment.id, employeeId: employees[1].id,
      answersJson: JSON.stringify([{ questionId: questions[0].id, answer: "Report it to the supervisor immediately", score: 2 }, { questionId: questions[1].id, answer: "False", score: 1 }, { questionId: questions[2].id, answer: "Stop, exit via marked route, assemble at muster point.", score: 3 }]),
      totalScore: 6, maxScore: 6, scorePercent: 100, result: "PASS", attemptNumber: 1, timeTakenSeconds: 540, submittedAt: new Date("2026-10-15T11:30:00Z"),
    },
  });
  await prisma.assessmentAttempt.create({
    data: {
      companyId, assessmentId: assessment.id, employeeId: employees[2].id,
      answersJson: JSON.stringify([{ questionId: questions[0].id, answer: "Ignore it", score: 0 }, { questionId: questions[1].id, answer: "False", score: 1 }, { questionId: questions[2].id, answer: "Not sure.", score: 0 }]),
      totalScore: 1, maxScore: 6, scorePercent: 17, result: "FAIL", attemptNumber: 1, timeTakenSeconds: 420, submittedAt: new Date("2026-10-15T11:28:00Z"),
    },
  });
  console.log("Seeded 1 Assessment + 2 AssessmentAttempt rows.");
}

async function seedEffectiveness(companyId, schedule, employees) {
  const existing = await prisma.trainingEffectiveness.count({ where: { companyId } });
  if (existing > 0) return console.log("TrainingEffectiveness already exists — skipping.");

  await prisma.trainingEffectiveness.create({
    data: {
      companyId, trainingScheduleId: schedule.id, employeeId: employees[1].id, preScore: 40, postScore: 85, scoreImprovement: 45,
      level1Reaction: 5, level2Learning: 85, level3Behavior: 4, level4Results: 4, effectivenessRating: "EXCELLENT", evaluationStage: "D30",
      applicationOfLearning: 4, behavioralChange: 4, skillImprovement: 4, productivityImprovement: 3, qualityImprovement: 4,
      trainingOutcome: "Visibly more proactive on hazard reporting.", recommendation: "No further training needed this cycle.",
      evaluationDate: new Date("2026-11-15"),
    },
  });
  console.log("Seeded 1 TrainingEffectiveness row.");
}

// ── Policy, OJT, checklist, documents, external, requirements ────────────

async function seedPolicy(companyId) {
  const existing = await prisma.trainingPolicy.count({ where: { companyId } });
  if (existing > 0) return console.log("TrainingPolicy already exists — skipping.");

  await prisma.trainingPolicy.create({
    data: {
      companyId, name: "Learning & Development Policy 2026", minAttendancePercent: 80, assessmentRequired: true, feedbackRequired: true,
      nominationCutoffDays: 3, externalBudgetCap: 50000, mandatoryTrainingGraceDays: 15, effectiveFrom: new Date("2026-04-01"),
      policyNumber: "LND-POL-2026", version: "1.0", approvalStatus: "APPROVED", approvedAt: new Date("2026-03-25"),
      reimbursementRules: "100% reimbursement for approved external trainings against invoice.",
      minTrainingHoursPerYear: 16, eligibilityRules: "All confirmed employees are eligible for nomination.",
      attendanceRules: "Minimum 80% session attendance required for completion credit.",
    },
  });
  console.log("Seeded 1 TrainingPolicy row.");
}

async function seedOjt(companyId, employees, trainers) {
  const existing = await prisma.ojtAssignment.count({ where: { companyId } });
  if (existing > 0) return console.log("OjtAssignment already exists — skipping.");

  await prisma.ojtAssignment.create({
    data: {
      companyId, employeeId: employees[16].id, mentorEmployeeId: employees[3].id, trainerId: trainers[0]?.id,
      startDate: new Date("2026-10-05"), endDate: new Date("2026-10-25"), skillsCovered: "Shop-floor SOP adherence, safety checklist usage",
      observation: "Picking up SOP steps steadily, needs more practice on checklist sign-off.", status: "IN_PROGRESS",
    },
  });
  console.log("Seeded 1 OjtAssignment row.");
}

async function seedChecklist(companyId) {
  const existing = await prisma.trainingChecklist.count({ where: { companyId } });
  if (existing > 0) return console.log("TrainingChecklist already exists — skipping.");

  const checklist = await prisma.trainingChecklist.create({ data: { companyId, name: "Pre-Training Logistics Checklist", checklistType: "PRE" } });
  await prisma.trainingChecklistItem.create({ data: { checklistId: checklist.id, label: "Venue booked and confirmed", sortOrder: 1, isMandatory: true } });
  await prisma.trainingChecklistItem.create({ data: { checklistId: checklist.id, label: "Trainer briefed on headcount and material", sortOrder: 2, isMandatory: true } });
  await prisma.trainingChecklistItem.create({ data: { checklistId: checklist.id, label: "Attendance sheet printed", sortOrder: 3, isMandatory: false } });
  console.log("Seeded 1 TrainingChecklist + 3 TrainingChecklistItem rows.");
}

async function seedSkillRequirement(companyId, skill, levels, departmentId) {
  const existing = await prisma.skillRequirement.count({ where: { companyId } });
  if (existing > 0) return console.log("SkillRequirement already exists — skipping.");

  await prisma.skillRequirement.create({
    data: { companyId, skillId: skill.id, departmentId, requiredLevelId: levels[2].id, jobRole: "Team Lead" },
  });
  console.log("Seeded 1 SkillRequirement row.");
}

async function seedCompetencyRequirement(companyId, competency, levels, departmentId) {
  const existing = await prisma.competencyRequirement.count({ where: { companyId } });
  if (existing > 0) return console.log("CompetencyRequirement already exists — skipping.");

  await prisma.competencyRequirement.create({
    data: { companyId, competencyId: competency.id, departmentId, requiredLevelId: levels[2].id, jobRole: "Team Lead" },
  });
  console.log("Seeded 1 CompetencyRequirement row.");
}

async function seedTrainingDocument(companyId, program, employees) {
  const existing = await prisma.trainingDocument.count({ where: { companyId } });
  if (existing > 0) return console.log("TrainingDocument already exists — skipping.");

  await prisma.trainingDocument.create({
    data: {
      companyId, title: "Workplace Safety Induction — Slide Deck", docType: "MATERIAL", filePath: "/uploads/training/safety-induction-deck.pdf",
      fileSize: 2_400_000, mimeType: "application/pdf", trainingProgramId: program.id, remarks: "Shared with all attendees before the session.",
    },
  });
  await prisma.trainingDocument.create({
    data: {
      companyId, title: "Safety Induction — Attendance Sheet (Oct 2026)", docType: "ATTENDANCE_SHEET", filePath: "/uploads/training/attendance-oct2026.pdf",
      fileSize: 180_000, mimeType: "application/pdf", trainingProgramId: program.id, employeeId: employees[1].id,
    },
  });
  console.log("Seeded 2 TrainingDocument rows.");
}

async function seedExternalTraining(companyId, provider, employees) {
  const existing = await prisma.externalTraining.count({ where: { companyId } });
  if (existing > 0) return console.log("ExternalTraining already exists — skipping.");

  const external = await prisma.externalTraining.create({
    data: {
      companyId, title: "Advanced Leadership Workshop", providerName: provider?.name ?? "LeadForward Academy", providerId: provider?.id,
      providerContact: provider?.contactName, trainerName: "Karan Shah", startDate: new Date("2026-12-10"), endDate: new Date("2026-12-11"),
      poNumber: "PO-2026-0451", poAmount: 30000, invoiceNumber: "INV-9981", invoiceAmount: 30000, invoiceDate: new Date("2026-12-12"),
      paymentStatus: "PARTIAL", paidAmount: 15000, paidDate: new Date("2026-12-15"), certificateIssued: false, status: "APPROVED",
      currentStageOrder: 3, employeeIds: JSON.stringify([employees[5].id, employees[6].id]),
    },
  });

  await prisma.externalTrainingParticipant.create({
    data: { companyId, externalTrainingId: external.id, employeeId: employees[5].id, status: "NOMINATED" },
  });
  await prisma.externalTrainingParticipant.create({
    data: { companyId, externalTrainingId: external.id, employeeId: employees[6].id, status: "NOMINATED" },
  });
  console.log("Seeded 1 ExternalTraining + 2 ExternalTrainingParticipant rows.");
}

async function main() {
  await assertDemoDatabase();
  const company = await prisma.company.findUnique({ where: { code: "DEMO" } });
  if (!company) { console.error('No "DEMO" company found.'); process.exit(1); }
  const companyId = company.id;

  const employees = await prisma.employee.findMany({ where: { companyId }, orderBy: { id: "asc" } });
  const jobInfos = await prisma.jobInfo.findMany({ where: { employee: { companyId } }, orderBy: { employeeId: "asc" } });
  const departmentId = jobInfos[0]?.departmentId ?? null;

  const program = await prisma.trainingProgram.findFirst({ where: { companyId } });
  const schedule = await prisma.trainingSchedule.findFirst({ where: { companyId } });
  if (!program || !schedule) {
    console.error("No TrainingProgram/Schedule found — run seed-demo-recruitment-learning-visitor.mjs first.");
    process.exit(1);
  }
  const competency = await prisma.competency.findFirst({ where: { companyId } });
  const skill = await prisma.skill.findFirst({ where: { companyId } });
  const levels = await prisma.skillLevel.findMany({ where: { companyId }, orderBy: { levelNumber: "asc" } });
  if (!competency || !skill || levels.length < 3) {
    console.error("Expected Competency/Skill/SkillLevel rows from seed-demo-learning-depth.mjs — run that first.");
    process.exit(1);
  }

  await seedTrainers(companyId, employees);
  const trainers = await prisma.trainer.findMany({ where: { companyId } });

  await seedVenues(companyId);
  const venues = await prisma.trainingVenue.findMany({ where: { companyId } });

  await seedMentors(companyId, employees);
  await seedMethods(companyId);
  await seedResources(companyId, venues);
  await seedProviders(companyId);
  const provider = await prisma.trainingProvider.findFirst({ where: { companyId } });
  await seedCertificationMasters(companyId);

  const plan = await seedTrainingPlan(companyId, program, trainers, departmentId, competency);
  await seedMonthlyPlan(companyId, plan, program, trainers, venues, departmentId);

  await seedTrainingNeeds(companyId, employees, competency, skill, levels, program);
  await seedTrainingHistory(companyId, employees, program, schedule, competency, trainers, venues);

  const { questions } = await seedQuestionBank(companyId, competency, program);
  await seedAssessments(companyId, program, schedule, employees, questions);
  await seedEffectiveness(companyId, schedule, employees);

  await seedPolicy(companyId);
  await seedOjt(companyId, employees, trainers);
  await seedChecklist(companyId);
  await seedSkillRequirement(companyId, skill, levels, departmentId);
  await seedCompetencyRequirement(companyId, competency, levels, departmentId);
  await seedTrainingDocument(companyId, program, employees);
  await seedExternalTraining(companyId, provider, employees);

  console.log("Done.");
}

main()
  .catch((err) => { console.error(err); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
