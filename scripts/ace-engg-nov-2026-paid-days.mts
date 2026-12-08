/**
 * ACE Engg (company 6) — November 2026 attendance from the client's salary
 * sheet "ACE Engg Nov 2026 Salary.xlsx" (Paid Days column). HRMS has only
 * partial punches for ACE Engg in November (Diwansu none), and the client
 * gives no day-by-day sheet, so the month summary is set directly:
 *   payableDays = sheet Paid Days, lopDays = 30 − Paid Days,
 *   late / early-out / OT minutes = 0 (the sheet pays no OT and cuts no LOM),
 *   status FINALIZED + verified, so payroll can calculate.
 * DailyAttendance rows are not touched. A later "refresh summary" from the
 * daily rows would overwrite these numbers.
 *
 * Then creates the ACE Engg November 2026 payroll run (if missing) and
 * calculates it — same call as Salary Processing → Calculate. Not approved.
 *
 *   npx tsx scripts/ace-engg-nov-2026-paid-days.mts            dry run
 *   npx tsx scripts/ace-engg-nov-2026-paid-days.mts --apply    write + calculate
 */
import 'dotenv/config';
import fs from 'node:fs';
import { prisma } from '../src/lib/prisma';
import { calculatePayrollRun } from '../src/lib/payrollCalculation';

const APPLY = process.argv.includes('--apply');
const COMPANY_ID = 6; // Ace Engineering (ACE Engg)
const YEAR = 2026, MONTH = 11, DAYS = 30;

// HRMS code → paid days on the client's sheet
const PAID: Record<string, { name: string; paid: number }> = {
  ACEENG01: { name: 'M AJITH', paid: 30 },
  ACEENG03: { name: 'BASAVARAJU', paid: 30 },
  ACEENG06: { name: 'MURUGAN MS', paid: 30 },
  ACEENG14: { name: 'PAVAN GOWDA', paid: 30 },
  ACEENG16: { name: 'VISHAL', paid: 25 },
  ACEENG24: { name: 'KISHOR KUMAR M', paid: 18 },
  ACEENG25: { name: 'DIWANSU', paid: 27 },
  ACEENG23: { name: 'SUDHAGARAN CHINNAVAN', paid: 29 },
};

const dbName = (await prisma.$queryRawUnsafe<{ db: string }[]>('SELECT DB_NAME() AS db'))[0]?.db;
if (dbName !== 'acehrms') throw new Error(`Expected database acehrms, .env points at ${dbName}`);

const emps = await prisma.employee.findMany({
  where: { companyId: COMPANY_ID, employeeCode: { in: Object.keys(PAID) }, deletedAt: null },
  select: { id: true, employeeCode: true, firstName: true, isActive: true },
});
if (emps.length !== Object.keys(PAID).length) throw new Error(`Found ${emps.length} of ${Object.keys(PAID).length} employees`);
for (const e of emps) {
  const want = PAID[e.employeeCode].name.split(' ')[0];
  if (!e.firstName.toUpperCase().includes(want)) throw new Error(`${e.employeeCode} is ${e.firstName}, expected ${PAID[e.employeeCode].name}`);
  if (!e.isActive) throw new Error(`${e.employeeCode} is inactive`);
}

const existingRun = await prisma.payrollRun.findUnique({ where: { companyId_year_month: { companyId: COMPANY_ID, year: YEAR, month: MONTH } } });
if (existingRun && !['DRAFT', 'CALCULATED'].includes(existingRun.status)) throw new Error(`Nov run ${existingRun.id} is ${existingRun.status}; not touching it`);

const before = await prisma.monthlyAttendanceSummary.findMany({ where: { year: YEAR, month: MONTH, employeeId: { in: emps.map((e) => e.id) } } });
console.log(`Database ${dbName}, ${emps.length} employees, Nov run: ${existingRun ? `#${existingRun.id} ${existingRun.status}` : 'none (will create)'}`);
for (const e of emps) {
  const s = before.find((b) => b.employeeId === e.id);
  const p = PAID[e.employeeCode].paid;
  console.log(`  ${e.employeeCode.padEnd(9)} ${e.firstName.padEnd(22)} now: ${s ? `${s.status} paid ${Number(s.payableDays)} lop ${Number(s.lopDays)}` : 'no summary'}  →  paid ${p}, lop ${DAYS - p}`);
}
if (!APPLY) {
  console.log('\nDry run. Pass --apply to write.');
  await prisma.$disconnect();
  process.exit(0);
}

fs.mkdirSync('backups', { recursive: true });
const backup = `backups/ace-engg-nov-paid-days-before-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
fs.writeFileSync(backup, JSON.stringify({ summaries: before, run: existingRun }, null, 1));
console.log(`\nBackup: ${backup}`);

const now = new Date();
for (const e of emps) {
  const paid = PAID[e.employeeCode].paid;
  const data = {
    totalWorkingDays: DAYS,
    payableDays: paid,
    lopDays: DAYS - paid,
    lateMinutesTotal: 0,
    earlyOutMinutesTotal: 0,
    otMinutesTotal: 0,
    status: 'FINALIZED',
    finalizedAt: now,
    verifiedAt: now,
  };
  await prisma.monthlyAttendanceSummary.upsert({
    where: { employeeId_year_month: { employeeId: e.id, year: YEAR, month: MONTH } },
    update: data,
    create: { employeeId: e.id, year: YEAR, month: MONTH, presentDays: paid, ...data },
  });
}
console.log('Summaries set for', emps.length);

const run = existingRun ?? (await prisma.payrollRun.create({ data: { companyId: COMPANY_ID, year: YEAR, month: MONTH } }));
console.log(`Calculating run #${run.id} ...`);
const result = await calculatePayrollRun(run.id);
console.log('Result', result);
await prisma.$disconnect();
