/**
 * Mocks real request rows — not just attendance — for every Workforce
 * approval queue: Leave, Permission, Mispunch, On-Duty, WFH, Overtime,
 * Comp-Off. Each type gets a spread across every status it can be in, so
 * Approvals/ESS/pending-count badges all have something real.
 *
 * SAFETY: refuses to run against anything but a database literally named
 * "hrmsdemo". Idempotent — skips a request type entirely if any row of
 * that type already exists for a DEMO employee.
 *
 *   node scripts/seed-demo-workforce-requests.mjs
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

function workdayBefore(daysAgo) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  if (d.getDay() === 0) d.setDate(d.getDate() - 1); // avoid Sunday
  d.setHours(0, 0, 0, 0);
  return d;
}

const STATUSES_4STAGE = ["pending_manager", "pending_hr", "approved", "rejected"];

async function seedLeave(employees, leaveTypes, adminUserId) {
  const count = await prisma.leaveApplication.count({ where: { employee: { companyId: 1 } } });
  if (count > 0) return console.log("LeaveApplication rows already exist — skipping.");

  const types = Object.values(leaveTypes);
  for (let i = 0; i < 8; i++) {
    const emp = employees[(i + 1) % employees.length];
    const status = STATUSES_4STAGE[i % STATUSES_4STAGE.length];
    const from = workdayBefore(5 + i * 3);
    const to = new Date(from);
    to.setDate(to.getDate() + (i % 3));
    const days = (to - from) / 86400000 + 1;
    await prisma.leaveApplication.create({
      data: {
        employeeId: emp.id, leaveMasterId: types[i % types.length].id, fromDate: from, toDate: to,
        numberOfDays: days, reason: "Personal work", status, companyId: 1,
        ...(status !== "pending_manager" ? { managerActionByUserId: adminUserId, managerActionAt: from } : {}),
        ...(status === "approved" ? { approvedByUserId: adminUserId, approvedAt: from } : {}),
        ...(status === "rejected" ? { rejectionReason: "Insufficient balance for this period." } : {}),
      },
    });
  }
  console.log("Seeded 8 LeaveApplication rows across pending_manager/pending_hr/approved/rejected.");
}

async function seedPermission(employees, adminUserId) {
  const count = await prisma.permissionRequest.count({ where: { employee: { companyId: 1 } } });
  if (count > 0) return console.log("PermissionRequest rows already exist — skipping.");
  for (let i = 0; i < 6; i++) {
    const emp = employees[(i + 2) % employees.length];
    const status = STATUSES_4STAGE[i % STATUSES_4STAGE.length];
    const date = workdayBefore(3 + i * 2);
    const from = new Date(date); from.setHours(10, 0, 0, 0);
    const to = new Date(date); to.setHours(12, 0, 0, 0);
    await prisma.permissionRequest.create({
      data: {
        employeeId: emp.id, date, fromTime: from, toTime: to, hours: 2, reason: "Personal errand", status,
        ...(status !== "pending_manager" ? { managerActionByUserId: adminUserId, managerActionAt: date } : {}),
        ...(status === "approved" ? { approvedByUserId: adminUserId, approvedAt: date } : {}),
        ...(status === "rejected" ? { rejectionReason: "Exceeds monthly free hours." } : {}),
      },
    });
  }
  console.log("Seeded 6 PermissionRequest rows.");
}

async function seedMispunch(employees, adminUserId) {
  const count = await prisma.mispunchCorrection.count({ where: { employee: { companyId: 1 } } });
  if (count > 0) return console.log("MispunchCorrection rows already exist — skipping.");
  for (let i = 0; i < 6; i++) {
    const emp = employees[(i + 3) % employees.length];
    const status = STATUSES_4STAGE[i % STATUSES_4STAGE.length];
    const date = workdayBefore(4 + i * 2);
    const inTime = new Date(date); inTime.setHours(9, 5, 0, 0);
    const outTime = new Date(date); outTime.setHours(18, 10, 0, 0);
    await prisma.mispunchCorrection.create({
      data: {
        employeeId: emp.id, date, requestedInTime: inTime, requestedOutTime: outTime, reason: "Biometric device was offline", status,
        ...(status !== "pending_manager" ? { managerActionByUserId: adminUserId, managerActionAt: date } : {}),
        ...(status === "approved" ? { hrActionByUserId: adminUserId, hrActionAt: date } : {}),
        ...(status === "rejected" ? { hrRejectionReason: "No supporting evidence provided." } : {}),
      },
    });
  }
  console.log("Seeded 6 MispunchCorrection rows.");
}

async function seedOnDuty(employees, adminUserId) {
  const count = await prisma.onDutyRequest.count({ where: { employee: { companyId: 1 } } });
  if (count > 0) return console.log("OnDutyRequest rows already exist — skipping.");
  for (let i = 0; i < 6; i++) {
    const emp = employees[(i + 4) % employees.length];
    const status = STATUSES_4STAGE[i % STATUSES_4STAGE.length];
    const from = workdayBefore(6 + i * 2);
    await prisma.onDutyRequest.create({
      data: {
        employeeId: emp.id, fromDate: from, toDate: from, location: "Client Site, Chennai", purpose: "Client review meeting",
        durationType: "full_day", status,
        ...(status !== "pending_manager" ? { managerActionByUserId: adminUserId, managerActionAt: from } : {}),
        ...(status === "approved" ? { approvedByUserId: adminUserId, approvedAt: from } : {}),
        ...(status === "rejected" ? { rejectionReason: "Not pre-approved by client." } : {}),
      },
    });
  }
  console.log("Seeded 6 OnDutyRequest rows.");
}

async function seedWfh(employees, adminUserId) {
  const count = await prisma.wfhRequest.count({ where: { employee: { companyId: 1 } } });
  if (count > 0) return console.log("WfhRequest rows already exist — skipping.");
  for (let i = 0; i < 6; i++) {
    const emp = employees[(i + 5) % employees.length];
    const status = STATUSES_4STAGE[i % STATUSES_4STAGE.length];
    const from = workdayBefore(2 + i * 2);
    await prisma.wfhRequest.create({
      data: {
        employeeId: emp.id, fromDate: from, toDate: from, reason: "Internet technician visit at home", status,
        ...(status !== "pending_manager" ? { managerActionByUserId: adminUserId, managerActionAt: from } : {}),
        ...(status === "approved" ? { approvedByUserId: adminUserId, approvedAt: from } : {}),
        ...(status === "rejected" ? { rejectionReason: "Team has an on-site client visit that day." } : {}),
      },
    });
  }
  console.log("Seeded 6 WfhRequest rows.");
}

async function seedOt(employees, adminUserId) {
  const count = await prisma.oTRequest.count({ where: { employee: { companyId: 1 } } });
  if (count > 0) return console.log("OTRequest rows already exist — skipping (employee-initiated OT requests, separate from the attendance-driven OT queue).");
  for (let i = 0; i < 4; i++) {
    const emp = employees[(i + 6) % employees.length];
    const status = STATUSES_4STAGE[i % STATUSES_4STAGE.length];
    const date = workdayBefore(7 + i * 3);
    await prisma.oTRequest.create({
      data: {
        employeeId: emp.id, date, requestedMinutes: 90, reason: "Month-end closing work", status,
        ...(status !== "pending_manager" ? { managerActionByUserId: adminUserId, managerActionAt: date } : {}),
        ...(status === "approved" ? { hrActionByUserId: adminUserId, hrActionAt: date } : {}),
        ...(status === "rejected" ? { hrRejectionReason: "Not pre-approved by manager before the fact." } : {}),
      },
    });
  }
  console.log("Seeded 4 employee-initiated OTRequest rows.");
}

async function seedCompOff(employees, adminUserId) {
  const count = await prisma.compOffRequest.count({ where: { employee: { companyId: 1 } } });
  if (count > 0) return console.log("CompOffRequest rows already exist — skipping.");
  const statuses = ["pending", "approved", "rejected"];
  for (let i = 0; i < 4; i++) {
    const emp = employees[(i + 7) % employees.length];
    const status = statuses[i % statuses.length];
    const workedDate = workdayBefore(14 + i * 3);
    const requestedDate = workdayBefore(2 + i);
    await prisma.compOffRequest.create({
      data: {
        employeeId: emp.id, workedDate, requestedDate, reason: "Worked on a weekly-off for a production deadline", status,
        ...(status === "approved" ? { approvedByUserId: adminUserId, approvedAt: workedDate } : {}),
        ...(status === "rejected" ? { rejectedByUserId: adminUserId, rejectedAt: workedDate, rejectionReason: "Weekly-off work was not pre-authorized." } : {}),
      },
    });
  }
  console.log("Seeded 4 CompOffRequest rows.");
}

async function main() {
  await assertDemoDatabase();
  const admin = await prisma.user.findUnique({ where: { email: "admin@demo.suki.hrms" } });
  if (!admin) { console.error("DEMO admin login not found."); process.exit(1); }

  const employees = await prisma.employee.findMany({ where: { companyId: 1 }, orderBy: { id: "asc" } });
  const leaveTypes = Object.fromEntries((await prisma.leaveMaster.findMany({ where: { code: { in: ["CL", "SL", "EL"] } } })).map((l) => [l.code, l]));

  await seedLeave(employees, leaveTypes, admin.id);
  await seedPermission(employees, admin.id);
  await seedMispunch(employees, admin.id);
  await seedOnDuty(employees, admin.id);
  await seedWfh(employees, admin.id);
  await seedOt(employees, admin.id);
  await seedCompOff(employees, admin.id);

  console.log("Done.");
}

main()
  .catch((err) => { console.error(err); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
