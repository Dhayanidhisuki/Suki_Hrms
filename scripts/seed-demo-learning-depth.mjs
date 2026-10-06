/**
 * Learning module depth beyond the basics already seeded (1 program/
 * schedule, 4 nominations): Training Attendance, Feedback, Skill &
 * Competency catalogues + employee levels, Individual Development Plans,
 * Induction program + assignment, Training Certificate, Budget + cost item.
 *
 * SAFETY: refuses to run against anything but a database literally named
 * "hrmsdemo". Idempotent — skips a section if it already has rows.
 *
 *   node scripts/seed-demo-learning-depth.mjs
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

async function seedAttendanceAndFeedback(companyId, schedule, employees) {
  const existing = await prisma.trainingAttendance.count({ where: { companyId } });
  if (existing > 0) return console.log("TrainingAttendance already exists — skipping attendance/feedback seed.");

  const picks = employees.slice(1, 5);
  const statuses = ["PRESENT", "PRESENT", "LATE", "ABSENT"];
  for (const [i, emp] of picks.entries()) {
    await prisma.trainingAttendance.create({
      data: { companyId, trainingScheduleId: schedule.id, employeeId: emp.id, status: statuses[i], attendedDuration: statuses[i] === "ABSENT" ? 0 : 3, scheduledDuration: 3, attendancePercent: statuses[i] === "ABSENT" ? 0 : 100 },
    });
    if (statuses[i] !== "ABSENT") {
      await prisma.trainingFeedback.create({
        data: { companyId, trainingScheduleId: schedule.id, employeeId: emp.id, trainerRating: 4, contentRating: 4, venueRating: 3, overallRating: 4, comments: "Useful session, well paced." },
      });
    }
  }
  console.log(`Seeded attendance for ${picks.length} employees (3 marked, 1 feedback skipped for the absentee) + feedback.`);
}

async function seedSkillsAndCompetency(companyId, employees) {
  const existing = await prisma.skillLevel.count({ where: { companyId } });
  if (existing > 0) return console.log("SkillLevel already exists — skipping skill/competency seed.");

  const levels = [];
  for (const [levelNumber, name] of [[1, "Beginner"], [2, "Intermediate"], [3, "Advanced"], [4, "Expert"]]) {
    levels.push(await prisma.skillLevel.create({ data: { companyId, levelNumber, name } }));
  }

  const skill = await prisma.skill.create({ data: { companyId, code: "SK-EXCEL", name: "Advanced Excel", category: "Technical" } });
  const competency = await prisma.competency.create({ data: { companyId, code: "COMP-LEAD", name: "People Leadership", category: "Behavioural" } });

  for (const [i, emp] of employees.slice(0, 4).entries()) {
    await prisma.employeeSkillLevel.create({ data: { companyId, employeeId: emp.id, skillId: skill.id, currentLevelId: levels[i % levels.length].id } });
    await prisma.employeeCompetency.create({ data: { companyId, employeeId: emp.id, competencyId: competency.id, currentLevelId: levels[i % levels.length].id, targetLevelId: levels[Math.min(i + 1, levels.length - 1)].id } });
  }
  console.log(`Seeded 4 SkillLevel bands, 1 Skill, 1 Competency, and ratings for 4 employees.`);

  await prisma.individualDevelopmentPlan.create({
    data: {
      companyId, employeeId: employees[0].id, title: "Leadership Development Plan", goal: "Move from Intermediate to Advanced in People Leadership",
      competencyId: competency.id, currentLevelId: levels[1].id, targetLevelId: levels[2].id, startDate: new Date("2026-10-01"), targetDate: new Date("2027-03-31"), status: "ACTIVE",
    },
  });
  console.log("Seeded 1 Individual Development Plan.");
}

async function seedInduction(companyId, employees) {
  const existing = await prisma.inductionProgram.count({ where: { companyId } });
  if (existing > 0) return console.log("InductionProgram already exists — skipping.");

  const program = await prisma.inductionProgram.create({
    data: { companyId, name: "New Joiner Induction", durationDays: 3, description: "Covers company policy, safety, and systems walkthrough." },
  });
  await prisma.inductionAssignment.create({
    data: { companyId, inductionProgramId: program.id, employeeId: employees[16].id, targetDate: new Date("2026-10-20"), status: "IN_PROGRESS" },
  });
  await prisma.inductionAssignment.create({
    data: { companyId, inductionProgramId: program.id, employeeId: employees[17].id, targetDate: new Date("2026-10-15"), completedDate: new Date("2026-10-14"), employeeConfirmed: true, confirmedAt: new Date("2026-10-14"), status: "COMPLETED" },
  });
  console.log("Seeded 1 InductionProgram + 2 assignments (1 in progress, 1 completed).");
}

async function seedCertificateAndBudget(companyId, program, employees) {
  const existing = await prisma.trainingCertificate.count({ where: { companyId } });
  if (existing === 0) {
    await prisma.trainingCertificate.create({
      data: { companyId, employeeId: employees[1].id, trainingProgramId: program.id, certificateNumber: `CERT-${program.id}-0001`, issueDate: new Date("2026-10-15"), expiryDate: new Date("2028-10-15") },
    });
    console.log("Seeded 1 TrainingCertificate.");
  } else {
    console.log("TrainingCertificate already exists — skipping.");
  }

  const budgetExisting = await prisma.trainingBudget.count({ where: { companyId } });
  if (budgetExisting === 0) {
    await prisma.trainingBudget.create({ data: { companyId, year: "2026-27", category: "Compliance", allocatedAmount: 200000, approvedAmount: 200000, utilizedAmount: 15000 } });
    console.log("Seeded 1 TrainingBudget.");
  } else {
    console.log("TrainingBudget already exists — skipping.");
  }

  const schedule = await prisma.trainingSchedule.findFirst({ where: { companyId } });
  const costExisting = await prisma.trainingCostItem.count({ where: { companyId } });
  if (costExisting === 0 && schedule) {
    await prisma.trainingCostItem.create({ data: { companyId, trainingScheduleId: schedule.id, head: "TRAINER_FEE", amount: 10000, description: "External safety trainer fee." } });
    await prisma.trainingCostItem.create({ data: { companyId, trainingScheduleId: schedule.id, head: "VENUE", amount: 5000, description: "Training hall booking." } });
    console.log("Seeded 2 TrainingCostItem rows.");
  } else {
    console.log("TrainingCostItem already exists or no schedule found — skipping.");
  }
}

async function main() {
  await assertDemoDatabase();
  const company = await prisma.company.findUnique({ where: { code: "DEMO" } });
  if (!company) { console.error('No "DEMO" company found.'); process.exit(1); }

  const employees = await prisma.employee.findMany({ where: { companyId: company.id }, orderBy: { id: "asc" } });
  const program = await prisma.trainingProgram.findFirst({ where: { companyId: company.id } });
  const schedule = await prisma.trainingSchedule.findFirst({ where: { companyId: company.id } });
  if (!program || !schedule) { console.error("No TrainingProgram/Schedule found — run seed-demo-recruitment-learning-visitor.mjs first."); process.exit(1); }

  await seedAttendanceAndFeedback(company.id, schedule, employees);
  await seedSkillsAndCompetency(company.id, employees);
  await seedInduction(company.id, employees);
  await seedCertificateAndBudget(company.id, program, employees);

  console.log("Done.");
}

main()
  .catch((err) => { console.error(err); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
