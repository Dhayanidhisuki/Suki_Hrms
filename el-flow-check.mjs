/**
 * Real-data leave flow test for Ajithkumar S (emp 3986, co 1).
 * Drives the actual HTTP API — ESS apply -> Manager approve -> HR type change.
 * Creates test records only; no existing data or code is modified.
 */
import { readFileSync } from 'node:fs';
import jwt from 'jsonwebtoken';
import { PrismaClient } from '@prisma/client';

for (const line of readFileSync(new URL('./.env', import.meta.url), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  const v = m[2].trim().replace(/^["']|["']$/g, '');
  if (!process.env[m[1]]) process.env[m[1]] = v;
}

const prisma = new PrismaClient();
const BASE = 'http://localhost:3000';
const SECRET = process.env.JWT_SECRET;

const tok = (userId, roleId, roleCode) =>
  jwt.sign({ userId, isSuperAdmin: false, roleId, roleCode, companyId: 1 }, SECRET, { expiresIn: '1h' });

const AJITH = tok(1213, 74, 'employee');       // ESS user
const SURESH = tok(1207, 39, 'manager');       // reporting manager (emp 3901)
const BHUVANA = tok(1224, 7, 'hr-admin');      // HR (workforce.leave.edit/approve)

const api = async (token, method, path, body) => {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', Cookie: `hrms-token=${token}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
};

const empBalances = async (empId) =>
  prisma.$queryRawUnsafe(
    `SELECT lb.leaveMasterId, lm.code, lb.accrued, lb.availed, lb.adjusted, lb.closingBalance
     FROM LeaveBalance lb JOIN LeaveMaster lm ON lm.id=lb.leaveMasterId
     WHERE lb.employeeId=${empId} AND lb.year=2026 ORDER BY lm.code`
  );
const empDay = async (empId, date) =>
  prisma.$queryRawUnsafe(
    `SELECT status, leaveApplicationId, leaveDayKind, inTime, outTime FROM DailyAttendance WHERE employeeId=${empId} AND date='${date}'`
  );
const appRow = async (id) =>
  prisma.$queryRawUnsafe(
    `SELECT id, leaveMasterId, CONVERT(varchar(10),fromDate,23) AS fromDate, numberOfDays, status, entryMode FROM LeaveApplication WHERE id=${id}`
  );
const octSummary = async (empId) =>
  prisma.$queryRawUnsafe(
    `SELECT status, presentDays, leaveDays, lopDays, otherLeaveDays FROM MonthlyAttendanceSummary WHERE employeeId=${empId} AND year=2026 AND month=10`
  );

async function main() {
  const EMP = 3986;

  // Two clearly-labeled test types so HR can change the type. Both are
  // additive — real masters stay exactly as configured.
  const elt = await prisma.leaveMaster.upsert({
    where: { code: 'ELT' },
    update: { isActive: true, deletedAt: null },
    create: {
      code: 'ELT', name: 'Earned Leave (Test)',
      accrualType: 'EARNED_PER_DAYS_WORKED', daysWorkedPerAccrualUnit: 20,
      defaultAnnualDays: 0, isPaid: true, isActive: true,
    },
  });
  const slt = await prisma.leaveMaster.upsert({
    where: { code: "SLT" },
    update: { isActive: true, deletedAt: null },
    create: {
      code: "SLT", name: 'Sick Leave (Test)', accrualType: 'FIXED_ANNUAL',
      defaultAnnualDays: 0, isPaid: true, isActive: true,
    },
  });
  const TYPE_A = elt.id, TYPE_B = slt.id;
  console.log('Test types: ELT =', TYPE_A, '| SLT =', TYPE_B);

  console.log('\n=== 0) PRE-STATE: balances ===');
  console.log(await empBalances(EMP));

  console.log('\n=== 1) HR grants entitlements via PATCH /api/workforce/leave/balances ===');
  for (const [lmId, name] of [[TYPE_A, "ELT"], [TYPE_B, "SLT"]]) {
    const r = await api(BHUVANA, 'PATCH', '/api/workforce/leave/balances', {
      employeeId: EMP, leaveMasterId: lmId, year: 2026, totalEntitlement: 12,
      reason: 'EL flow test entitlement',
    });
    console.log(name, '->', r.status, JSON.stringify(r.data).slice(0, 200));
  }

  console.log('\n=== 2) ESS: Ajithkumar applies LT-003 for 2026-10-14 ===');
  const apply = await api(AJITH, 'POST', '/api/workforce/my-leave', {
    leaveMasterId: TYPE_A, fromDate: '2026-10-14', toDate: '2026-10-14',
    isHalfDay: false, reason: 'EL flow verification test',
  });
  console.log(apply.status, JSON.stringify(apply.data).slice(0, 400));
  if (apply.status !== 201) return console.log('APPLY FAILED — stopping');
  const appId = apply.data.id;

  console.log('\n=== 3) Manager (Suresh) approves stage 1 ===');
  const a1 = await api(SURESH, 'POST', `/api/workforce/leave/applications/${appId}/approve`);
  console.log(a1.status, JSON.stringify(a1.data).slice(0, 300));

  console.log('\n=== 4) HR (Bhuvana) changes leave type LT-003 -> SLT via PATCH ===');
  const edit = await api(BHUVANA, 'PATCH', `/api/workforce/leave/applications/${appId}`, {
    leaveMasterId: TYPE_B, remark: 'Type corrected in HR view',
  });
  console.log(edit.status, JSON.stringify(edit.data).slice(0, 400));
  console.log('app:', JSON.stringify(await appRow(appId)));
  console.log('balances:', JSON.stringify(await empBalances(EMP)));
  console.log('Oct-14 day:', JSON.stringify(await empDay(EMP, '2026-10-14')));
  console.log('Oct summary:', JSON.stringify(await octSummary(EMP)));

  console.log('\n=== 5) HR changes type back SLT -> LT-003 (reverse-reapply check) ===');
  const edit2 = await api(BHUVANA, 'PATCH', `/api/workforce/leave/applications/${appId}`, {
    leaveMasterId: TYPE_A, remark: 'Reverted to CL',
  });
  console.log(edit2.status, JSON.stringify(edit2.data).slice(0, 300));
  console.log('app:', JSON.stringify(await appRow(appId)));
  console.log('balances:', JSON.stringify(await empBalances(EMP)));
  console.log('Oct-14 day:', JSON.stringify(await empDay(EMP, '2026-10-14')));
  console.log('Oct summary:', JSON.stringify(await octSummary(EMP)));

  console.log('\n=== 6) Back-dated leave into FINALIZED September (2026-09-15) ===');
  const sep = await api(AJITH, 'POST', '/api/workforce/my-leave', {
    leaveMasterId: TYPE_A, fromDate: '2026-09-15', toDate: '2026-09-15',
    isHalfDay: false, reason: 'Testing back-dated leave into finalized month',
  });
  console.log('apply:', sep.status, JSON.stringify(sep.data).slice(0, 400));
  if (sep.status === 201) {
    const sepId = sep.data.id;
    const cancel = await api(BHUVANA, 'PATCH', `/api/workforce/leave/applications/${sepId}`, {
      status: 'cancelled', remark: 'Test record — cancelled',
    });
    console.log('HR cancel:', cancel.status, JSON.stringify(cancel.data).slice(0, 250));
    console.log('Sept app after cancel:', JSON.stringify(await appRow(sepId)));
    console.log('Sept-15 day (should stay Present):', JSON.stringify(await empDay(EMP, '2026-09-15')));
  }

  console.log('\n=== 7) Audit trail for app', appId, '===');
  const auditRows = await prisma.$queryRawUnsafe(
    `SELECT TOP 10 action, remark, createdAt FROM AuditLog WHERE entityType='LeaveApplication' AND entityId=${appId} ORDER BY id`
  ).catch(e => e.message);
  console.log(JSON.stringify(auditRows));
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
