/**
 * KUN statutory registers — Form 15 (Leave with Wages, monthly Part I/II)
 * and Form 25 (Muster Roll day-hours grid).
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma } from '@/lib/prisma';
import { testTenant, req, createEmployee, purgeEmployee, type TestAuth } from './employee-helpers';

let adminAuth: TestAuth;
let companyId = 0;
let employeeId = 0;
const txnIds: number[] = [];
const attIds: number[] = [];
let runId = 0;

beforeAll(async () => {
  const t = await testTenant();
  adminAuth = t.adminAuth;
  companyId = t.companyId;

  // Grant the report permissions this suite needs (idempotent).
  for (const code of ['workforce.leave.view', 'workforce.attendance.view']) {
    const p = await prisma.permission.findFirst({ where: { code }, select: { id: true } });
    if (!p) continue;
    await prisma.rolePermission.upsert({
      where: { roleId_permissionId: { roleId: adminAuth.roleId, permissionId: p.id } },
      create: { roleId: adminAuth.roleId, permissionId: p.id },
      update: {},
    });
  }

  const e = await createEmployee(adminAuth, { firstName: 'Form', lastName: 'Register', joinDate: '2025-04-01' });
  employeeId = e.id;

  const leaveMaster = await prisma.leaveMaster.findFirst({ where: { code: 'EL' }, select: { id: true } });
  if (!leaveMaster) throw new Error('EL leave master missing');

  // Leave ledger: opening + accrual before Aug, an AVAIL inside Aug 2025.
  for (const t0 of [
    { txnType: 'OPENING', txnDate: new Date('2025-04-01'), days: 8 },
    { txnType: 'ACCRUAL', txnDate: new Date('2025-07-31'), days: 4 },
    { txnType: 'AVAIL', txnDate: new Date('2025-08-10'), days: -2 },
  ]) {
    const t1 = await prisma.leaveTransaction.create({
      data: {
        companyId, employeeId, leaveMasterId: leaveMaster.id, leaveYear: 'CY2025',
        txnType: t0.txnType, txnDate: t0.txnDate, days: t0.days,
      },
    });
    txnIds.push(t1.id);
  }

  // A payroll run + line for Aug 2025 (Part II wage register).
  const run = await prisma.payrollRun.create({
    data: { companyId, year: 2025, month: 8, status: 'LOCKED', lockedAt: new Date('2025-09-05') },
  });
  runId = run.id;
  await prisma.payrollLine.create({
    data: {
      payrollRunId: run.id, employeeId,
      totalWorkingDays: 31, payableDays: 29,
      grossEarnings: 30000, pfEmployee: 1800, esiEmployee: 0, lwfAmount: 20,
      professionalTax: 208, tds: 0, otherDeductionsTotal: 0, netSalary: 27972,
      status: 'payable',
    },
  });

  // DailyAttendance rows — 2 present days with OT + 1 absent.
  const shift = await prisma.shiftMaster.findFirst({ select: { id: true } });
  for (const [d, status, wm, ot] of [
    ['2025-08-01', 'present', 480, 60],
    ['2025-08-02', 'present', 460, 0],
    ['2025-08-04', 'absent', 0, 0],
  ] as const) {
    const a = await prisma.dailyAttendance.create({
      data: {
        employeeId, date: new Date(`${d}T00:00:00Z`), status,
        workingMinutes: wm, otMinutesApproved: ot,
        ...(shift ? { shiftMasterId: shift.id } : {}),
      },
    });
    attIds.push(a.id);
  }
});

afterAll(async () => {
  if (attIds.length) await prisma.dailyAttendance.deleteMany({ where: { id: { in: attIds } } });
  if (txnIds.length) await prisma.leaveTransaction.deleteMany({ where: { id: { in: txnIds } } });
  if (runId) {
    await prisma.payrollLine.deleteMany({ where: { payrollRunId: runId } });
    await prisma.payrollRun.delete({ where: { id: runId } });
  }
  if (employeeId) await purgeEmployee(employeeId);
});

describe('GET /api/compliance/form-15?year=&month= (KUN monthly register)', () => {
  it('Part I: EL begin/earned/availed/end from the leave ledger', async () => {
    const { GET } = await import('@/app/api/compliance/form-15/route');
    const res = await GET(req('http://localhost/api/compliance/form-15?year=2025&month=8', { auth: adminAuth }));
    expect(res.status).toBe(200);
    const j = await res.json();
    const row = j.part1.find((r: { employeeName: string }) => r.employeeName.includes('Register'));
    expect(row).toBeTruthy();
    expect(row.leave.earned).toEqual({ begin: 12, earned: 0, availed: 2, end: 10 });
  });

  it('Part II: wage register row from the payroll line', async () => {
    const { GET } = await import('@/app/api/compliance/form-15/route');
    const res = await GET(req('http://localhost/api/compliance/form-15?year=2025&month=8', { auth: adminAuth }));
    const j = await res.json();
    const row = j.part2.find((r: { employeeName: string }) => r.employeeName.includes('Register'));
    expect(row).toBeTruthy();
    expect(row.daysWorked).toBe(29);
    expect(row.grossWages).toBe(30000);
    expect(row.pf).toBe(1800);
    expect(row.netWages).toBe(27972);
    expect(row.paymentDate).toBe('2025-09-05');
  });

  it('CSV emits both parts with the statutory headers', async () => {
    const { GET } = await import('@/app/api/compliance/form-15/route');
    const res = await GET(req('http://localhost/api/compliance/form-15?year=2025&month=8&format=csv', { auth: adminAuth }));
    const text = await res.text();
    expect(text).toContain('PART I — LEAVE');
    expect(text).toContain('PART II — WAGE REGISTER');
    expect(text).toContain('Grand Total');
    expect(text).toContain('EL Begin');
  });
});

describe('GET /api/compliance/form-25 (KUN muster roll)', () => {
  it('day cells carry status + hours incl OT, with totals', async () => {
    const { GET } = await import('@/app/api/compliance/form-25/route');
    const res = await GET(req('http://localhost/api/compliance/form-25?year=2025&month=8', { auth: adminAuth }));
    expect(res.status).toBe(200);
    const j = await res.json();
    const row = j.rows.find((r: { employeeName: string }) => r.employeeName.includes('Register'));
    expect(row).toBeTruthy();
    expect(row.days[1].status).toBe('present');
    expect(row.days[1].hours).toBe(9); // 480 min work + 60 min OT
    expect(row.days[4].status).toBe('absent');
    expect(row.totals.daysWorked).toBe(2);
    expect(row.totals.hoursWorked).toBeCloseTo(9 + 460 / 60, 1);
  });

  it('CSV emits the register header and day columns', async () => {
    const { GET } = await import('@/app/api/compliance/form-25/route');
    const res = await GET(req('http://localhost/api/compliance/form-25?year=2025&month=8&format=csv', { auth: adminAuth }));
    const text = await res.text();
    expect(text).toContain('Muster Roll');
    expect(text).toContain('Day 31');
    expect(text).toContain('Total Days Worked');
    expect(text).toContain('P 9h');
  });
});
