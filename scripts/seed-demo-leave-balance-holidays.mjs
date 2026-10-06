/**
 * Closes two confirmed gaps:
 * 1. LeaveBalance — without this, finalizeApproval.ts treats every
 *    employee's balance as 0, so approving any pending leave application
 *    fails ("insufficient balance") even though the UI shows it fine.
 * 2. HolidayMaster — a 2026-27 calendar so leave day-counting's
 *    holiday-exclusion logic has something real to exclude.
 *
 * SAFETY: refuses to run against anything but a database literally named
 * "hrmsdemo". Idempotent — upserts by unique key.
 *
 *   node scripts/seed-demo-leave-balance-holidays.mjs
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

async function seedLeaveBalances(companyId) {
  const employees = await prisma.employee.findMany({ where: { companyId }, select: { id: true } });
  const leaveTypes = await prisma.leaveMaster.findMany({ where: { code: { in: ["CL", "SL", "EL"] } } });

  let n = 0;
  for (const emp of employees) {
    for (const lt of leaveTypes) {
      const accrued = Number(lt.defaultAnnualDays);
      await prisma.leaveBalance.upsert({
        where: { employeeId_leaveMasterId_year: { employeeId: emp.id, leaveMasterId: lt.id, year: 2026 } },
        update: {},
        create: {
          employeeId: emp.id, leaveMasterId: lt.id, year: 2026, leaveYear: "FY2026-27",
          openingBalance: 0, accrued, availed: 0, adjusted: 0, closingBalance: accrued,
        },
      });
      n++;
    }
  }
  console.log(`Seeded/confirmed ${n} LeaveBalance rows (${employees.length} employees x ${leaveTypes.length} leave types, FY2026-27).`);
}

async function seedHolidays(companyId) {
  const existing = await prisma.holidayMaster.count({ where: { companyId } });
  if (existing > 0) return console.log("HolidayMaster rows already exist — skipping.");

  const HOLIDAYS = [
    ["2026-01-26", "Republic Day", "GOVERNMENT"],
    ["2026-03-06", "Holi", "FESTIVAL"],
    ["2026-04-14", "Tamil New Year", "FESTIVAL"],
    ["2026-05-01", "May Day", "GOVERNMENT"],
    ["2026-08-15", "Independence Day", "GOVERNMENT"],
    ["2026-10-02", "Gandhi Jayanti", "GOVERNMENT"],
    ["2026-10-20", "Diwali", "FESTIVAL"],
    ["2026-12-25", "Christmas", "FESTIVAL"],
  ];
  for (const [date, name, holidayType] of HOLIDAYS) {
    await prisma.holidayMaster.upsert({
      where: { companyId_date: { companyId, date: new Date(date) } },
      update: { name, holidayType },
      create: { companyId, date: new Date(date), name, holidayType },
    });
  }
  console.log(`Seeded ${HOLIDAYS.length} HolidayMaster rows for 2026.`);
}

async function main() {
  await assertDemoDatabase();
  const company = await prisma.company.findUnique({ where: { code: "DEMO" } });
  if (!company) { console.error('No "DEMO" company found.'); process.exit(1); }

  await seedLeaveBalances(company.id);
  await seedHolidays(company.id);
  console.log("Done.");
}

main()
  .catch((err) => { console.error(err); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
