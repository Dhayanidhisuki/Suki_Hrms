/**
 * ACE (acehrms) — AEEIPL comp-off for November 2026, from the client file
 * "AEEIPL Attendance NOV- 2026.xlsx" (sheet "Att Working Days", column Coff).
 *
 * The sheet gives a count per employee, no dates. For all 8 people the count
 * equals their Nov LOP days in HRMS, so each LOP day becomes a comp-off day,
 * the same way October's C.OFF was loaded:
 *   1. a MANUAL comp-off credit (earned before HRMS go-live),
 *   2. an HR_ENTRY COMPOFF leave on that date, approved through the app's own
 *      commitLeaveApproval (daily row → Leave, summary refresh, comp-off debit).
 *
 * Default is a dry run (guards only). Pass --apply to write.
 *   npx tsx scripts/ace-nov-2026-compoff-aeeipl.mts [--apply]
 */
import 'dotenv/config';
import fs from 'node:fs';
import { prisma } from '../src/lib/prisma';
import { creditCompOff } from '../src/lib/compOffTransactions';
import { planFor, checkCanApprove, commitLeaveApproval, type LeaveApprovalTarget } from '../src/lib/leave/finalizeApproval';

const APPLY = process.argv.includes('--apply');
const COMPANY_ID = 1; // Ace Electrical Equipments India Pvt Ltd
const REASON = 'ACE November 2026 attendance (AEEIPL sheet): C.OFF';
const CREDIT_REASON = 'ACE C.OFF taken in November 2026 — earned before HRMS go-live (credited so the day can be entered as comp-off)';

// code → [count from sheet, dates (the employee's Nov LOP days)]
const PLAN: Record<string, { name: string; count: number; dates: string[] }> = {
  AEEIPL16: { name: 'JEUSH S', count: 1, dates: ['2026-11-03'] },
  AEEIPL22: { name: 'THANGAMANI B S', count: 3, dates: ['2026-11-17', '2026-11-18', '2026-11-19'] },
  AEEIPL870: { name: 'YOGESH R', count: 1, dates: ['2026-11-10'] },
  AEEIPL912: { name: 'SIVA RAM C', count: 1, dates: ['2026-11-05'] },
  AEEIPL103: { name: 'PRAKASH K', count: 1, dates: ['2026-11-11'] },
  AEEIPL132: { name: 'ARAVINDAN A', count: 1, dates: ['2026-11-30'] },
  AEEIPL900: { name: 'SIVA KUMAR K', count: 3, dates: ['2026-11-16', '2026-11-17', '2026-11-18'] },
  AEEIPL156: { name: 'SRIDHAR SHANMUGAM', count: 1, dates: ['2026-11-10'] },
};

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const db = prisma as any;

const db_ = await db.$queryRawUnsafe('SELECT DB_NAME() AS db');
if (db_[0].db !== 'acehrms') throw new Error(`Wrong database: ${db_[0].db}`);

const lm = await db.leaveMaster.findFirst({ where: { code: 'COMPOFF' } });
if (!lm) throw new Error('COMPOFF leave type missing');

const emps = await db.employee.findMany({ where: { companyId: COMPANY_ID, employeeCode: { in: Object.keys(PLAN) } }, select: { id: true, employeeCode: true, firstName: true } });
if (emps.length !== Object.keys(PLAN).length) throw new Error(`Matched ${emps.length} of ${Object.keys(PLAN).length} employees`);
const ids = emps.map((e: any) => e.id);

// ── Check every date is still LOP and there is no Nov COMPOFF leave already ──
for (const e of emps) {
  const p = PLAN[e.employeeCode];
  if (p.dates.length !== p.count) throw new Error(`${e.employeeCode}: dates ≠ count`);
  for (const ds of p.dates) {
    const row = await db.dailyAttendance.findUnique({ where: { employeeId_date: { employeeId: e.id, date: d(ds) } } });
    if (row?.status !== 'LOP') throw new Error(`${e.employeeCode} ${ds}: status is ${row?.status}, expected LOP`);
  }
}
const already = await db.leaveApplication.count({ where: { employeeId: { in: ids }, leaveMasterId: lm.id, fromDate: { gte: d('2026-11-01'), lt: d('2026-12-01') }, status: { not: 'cancelled' } } });
if (already) throw new Error(`${already} Nov COMPOFF leave(s) already exist for these people — stopping`);

// ── Backup ──
const snapshot = async () => ({
  summaries: await db.monthlyAttendanceSummary.findMany({ where: { employeeId: { in: ids }, year: 2026, month: 11 } }),
  daily: await db.dailyAttendance.findMany({ where: { employeeId: { in: ids }, date: { gte: d('2026-11-01'), lt: d('2026-12-01') } } }),
  compOffBalance: await db.compOffBalance.findMany({ where: { employeeId: { in: ids } } }),
  compOffTx: await db.compOffTransaction.findMany({ where: { employeeId: { in: ids } } }),
});
const before = await snapshot();
if (APPLY) {
  fs.mkdirSync('backups', { recursive: true });
  const f = `backups/ace-before-nov-compoff-aeeipl-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  fs.writeFileSync(f, JSON.stringify(before, null, 2));
  console.log('Backup:', f);
}

// ── Load ──
for (const e of emps) {
  const p = PLAN[e.employeeCode];
  for (const ds of p.dates) {
    const date = d(ds);
    const tag = `${e.employeeCode} ${p.name} ${ds}`;
    if (!APPLY) {
      // Guard check against a would-be target (balance check is skipped: the credit comes first on apply).
      const t: LeaveApprovalTarget = { id: 0, companyId: COMPANY_ID, employeeId: e.id, leaveMasterId: lm.id, fromDate: date, toDate: date, numberOfDays: 1, isHalfDay: false, leaveCode: 'COMPOFF', isPaid: lm.isPaid, countSandwichedNonWorking: lm.countSandwichedNonWorking };
      const plan = await planFor(t);
      const block = await checkCanApprove({ ...t, isPaid: false }, plan); // isPaid:false only to skip the balance check
      console.log(block ? `BLOCK ${tag}: ${block.reason} — ${block.message}` : `ok    ${tag} (plan ${plan.count} day)`);
      continue;
    }
    await creditCompOff(e.id, 1, date, 'MANUAL', undefined, CREDIT_REASON);
    const app = await db.leaveApplication.create({
      data: { employeeId: e.id, companyId: COMPANY_ID, leaveMasterId: lm.id, fromDate: date, toDate: date, numberOfDays: 1, isHalfDay: false, reason: REASON, status: 'pending_hr', entryMode: 'HR_ENTRY', calendarDays: 1, nonWorkingDaysCounted: 0 },
    });
    const t: LeaveApprovalTarget = { id: app.id, companyId: COMPANY_ID, employeeId: e.id, leaveMasterId: lm.id, fromDate: date, toDate: date, numberOfDays: 1, isHalfDay: false, leaveCode: 'COMPOFF', isPaid: lm.isPaid, countSandwichedNonWorking: lm.countSandwichedNonWorking };
    const plan = await planFor(t);
    const block = await checkCanApprove(t, plan);
    if (block) throw new Error(`${tag}: ${block.reason} — ${block.message} (leave #${app.id} left pending, credit made)`);
    await commitLeaveApproval(t, plan, null);
    console.log(`done  ${tag} → leave #${app.id}`);
  }
}

// ── Before / after ──
const after = await snapshot();
const row = (s: any[], id: number) => s.find((r: any) => r.employeeId === id);
console.table(emps.map((e: any) => {
  const b = row(before.summaries, e.id), a = row(after.summaries, e.id);
  return { code: e.employeeCode, name: PLAN[e.employeeCode].name, sheet: PLAN[e.employeeCode].count,
    'pay before': +b.payableDays, 'pay after': +a.payableDays, 'lop before': +b.lopDays, 'lop after': +a.lopDays, 'coff after': +a.compOffDays,
    'bal after': +(row(after.compOffBalance, e.id)?.balance ?? 0) };
}));
await db.$disconnect();
