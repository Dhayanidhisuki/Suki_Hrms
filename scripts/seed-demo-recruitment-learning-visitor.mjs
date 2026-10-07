/**
 * Mocks Recruitment (a candidate pipeline spanning every stage), Learning
 * (one program/schedule + nominations at PENDING/APPROVED), and Visitor
 * (gate passes across every status) for the DEMO company.
 *
 * SAFETY: refuses to run against anything but a database literally named
 * "hrmsdemo". Idempotent — skips a section if it already has rows.
 *
 *   node scripts/seed-demo-recruitment-learning-visitor.mjs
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

async function seedRecruitment() {
  const existing = await prisma.candidate.count({ where: { applicationNo: { startsWith: "APP/2026/DEMO" } } });
  if (existing > 0) return console.log("DEMO candidates already exist — skipping recruitment seed.");

  const dept = await prisma.department.findFirst({ where: { code: "20" } }); // SALES
  const designation = await prisma.designation.findFirst({ where: { code: "106" } }); // SALES INCHARGE
  const statuses = Object.fromEntries((await prisma.recruitmentStatus.findMany()).map((s) => [s.statusCode, s]));

  const jobPosting = await prisma.jobPosting.create({
    data: { title: "Sales Executive", departmentId: dept?.id, designationId: designation?.id, vacancies: 2, status: "Open" },
  });

  const NAMES = ["Arjun Menon", "Sneha Pillai", "Vikram Das", "Lakshmi Narayan", "Rohan Iyer", "Divya Krishnan"];
  const STAGES = [
    { code: "NEW", email: "arjun.demo@example.com" },
    { code: "INTERVIEW_SCHEDULED", email: "sneha.demo@example.com" },
    { code: "FINAL_APPROVAL", email: "vikram.demo@example.com", offer: "Draft" },
    { code: "OFFER_SENT", email: "lakshmi.demo@example.com", offer: "Sent" },
    { code: "JOINING_PENDING", email: "rohan.demo@example.com", offer: "Sent", joining: { joiningStatus: "Joining Approval", approvalStatus: "Pending" } },
    { code: "JOINED", email: "divya.demo@example.com", offer: "Sent", joining: { joiningStatus: "Joined", approvalStatus: "Approved" } },
  ];

  let seq = 1;
  for (let i = 0; i < STAGES.length; i++) {
    const s = STAGES[i];
    const [firstName, lastName] = NAMES[i].split(" ");
    const candidate = await prisma.candidate.create({
      data: {
        applicationNo: `APP/2026/DEMO${String(seq++).padStart(3, "0")}`,
        firstName, lastName, mobile: `98765${String(10000 + i)}`, email: s.email,
        departmentId: dept?.id, designationId: designation?.id, jobPostingId: jobPosting.id,
        currentStatusId: statuses[s.code]?.id ?? null,
      },
    });

    if (s.offer) {
      const offer = await prisma.offerLetter.create({
        data: {
          candidateId: candidate.id, offerNo: `HRM/OFL/2026/${String(seq).padStart(4, "0")}`, status: s.offer,
          proposedSalary: 35000, ctc: 42000, employmentType: "Permanent", probationMonths: 6,
          ...(s.offer === "Sent" ? { sentAt: new Date() } : {}),
        },
      });
      if (s.joining) {
        await prisma.candidateJoining.create({
          data: { candidateId: candidate.id, offerLetterId: offer.id, joiningDate: new Date(), ...s.joining },
        });
      }
    }
    console.log(`Candidate ${candidate.applicationNo} (${NAMES[i]}) — ${s.code}`);
  }
}

async function seedLearning(employees) {
  const existing = await prisma.trainingProgram.count({ where: { companyId: 1 } });
  if (existing > 0) return console.log("TrainingProgram already exists — skipping learning seed.");

  const program = await prisma.trainingProgram.create({
    data: { companyId: 1, code: "TP-001", name: "Workplace Safety Induction", category: "Compliance", method: "Classroom", duration: 4, isMandatory: true },
  });
  const schedule = await prisma.trainingSchedule.create({
    data: { companyId: 1, trainingProgramId: program.id, title: "Safety Induction — Oct Batch", scheduledDate: new Date("2026-10-15"), startTime: "10:00", endTime: "13:00", maxParticipants: 20 },
  });

  const picks = [employees[1], employees[2], employees[3], employees[4]];
  const statuses = ["PENDING", "PENDING", "APPROVED", "APPROVED"];
  for (let i = 0; i < picks.length; i++) {
    await prisma.trainingNomination.create({
      data: { companyId: 1, trainingScheduleId: schedule.id, employeeId: picks[i].id, reason: "MANDATORY", status: statuses[i] },
    });
  }
  console.log(`Seeded 1 training program/schedule and ${picks.length} nominations (2 PENDING, 2 APPROVED).`);
}

async function seedVisitor(employees) {
  const existing = await prisma.visitorGatePass.count({ where: { companyId: 1 } });
  if (existing > 0) return console.log("VisitorGatePass already exists — skipping visitor seed.");

  const host = employees[0];
  const STATUSES = ["PENDING_APPROVAL", "APPROVED", "CHECKED_IN", "CHECKED_OUT", "REJECTED"];
  for (let i = 0; i < STATUSES.length; i++) {
    const visitDate = new Date();
    visitDate.setDate(visitDate.getDate() - i);
    await prisma.visitorGatePass.create({
      data: {
        companyId: 1, gatePassNo: `GPN/GP/${String(i + 1).padStart(4, "0")}`, passType: "GATE_PASS", status: STATUSES[i],
        visitorName: `Visitor ${i + 1}`, mobileNo: `90000000${i}`, visitDate,
        validFrom: visitDate, validTo: visitDate, personToMeetId: host.id, purposeValue: "Business Meeting",
        qrToken: `demo-qr-${i + 1}-${Date.now()}`,
      },
    });
  }
  console.log(`Seeded ${STATUSES.length} VisitorGatePass rows across every status.`);
}

async function main() {
  await assertDemoDatabase();
  const employees = await prisma.employee.findMany({ where: { companyId: 1 }, orderBy: { id: "asc" } });

  await seedRecruitment();
  await seedLearning(employees);
  await seedVisitor(employees);

  console.log("Done.");
}

main()
  .catch((err) => { console.error(err); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
