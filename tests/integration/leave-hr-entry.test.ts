/**
 * HR Leave Entry (2026-10-08) against the real dev database:
 *
 *   - entitlement override: totalEntitlement → adjusted, closing recomputed,
 *     HR_ADJUSTMENT ledger row, reason mandatory
 *   - HR entry with autoApprove lands approved: balance debited, Leave rows
 *     written, entryMode/createdByUserId recorded
 *   - HR edit of an approved leave reverses the old days and applies the new
 *   - a refused edit (overlap / insufficient balance) leaves the original intact
 *   - HR edit to cancelled restores the balance
 *
 * Year 2097 (own employee + temp leave type). May 2097 starts on a Wednesday:
 * Sun 5, Mon 6 … Fri 10, Sun 12, Mon 13 … Fri 17, Sun 19, Mon 20.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { createTestEmployee, deleteTestEmployee } from './fixtures';

const YEAR = 2097;
const OLD_EMP_CODE = 'TEST-AUTO-LEAVEHR97';
const TYPE_CODE = 'TSTHR97';
const NEEDED_PERMISSIONS = ['workforce.leave.view', 'workforce.leave.edit'];

let companyId: number;
let auth: { roleId: number; userId: number };
let employeeId: number;
let typeId: number;
const tempGrantIds: number[] = [];

function req(url: string, opts: { method?: string; body?: unknown } = {}) {
  const headers = new Headers({
    'content-type': 'application/json',
    'x-role-id': String(auth.roleId),
    'x-user-id': String(auth.userId),
    'x-company-id': String(companyId),
  });
  return new NextRequest(new URL(url, 'http://localhost'), {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
}
const day = (m: number, d: number) => new Date(Date.UTC(YEAR, m - 1, d));
const ymd = (m: number, d: number) => `${YEAR}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const params = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });

async function hrEnter(body: Record<string, unknown>) {
  const { POST } = await import('@/app/api/workforce/leave/applications/route');
  return POST(req('http://localhost/api/workforce/leave/applications', { method: 'POST', body: { employeeId, leaveMasterId: typeId, autoApprove: true, ...body } }));
}
async function hrEdit(id: number, body: Record<string, unknown>) {
  const { PATCH } = await import('@/app/api/workforce/leave/applications/[id]/route');
  return PATCH(req(`http://localhost/api/workforce/leave/applications/${id}`, { method: 'PATCH', body }), params(id));
}
async function setEntitlement(body: Record<string, unknown>) {
  const { PATCH } = await import('@/app/api/workforce/leave/balances/route');
  return PATCH(req('http://localhost/api/workforce/leave/balances', { method: 'PATCH', body: { employeeId, leaveMasterId: typeId, year: YEAR, ...body } }));
}
async function balance() {
  const b = await prisma.leaveBalance.findUnique({ where: { employeeId_leaveMasterId_year: { employeeId, leaveMasterId: typeId, year: YEAR } } });
  return Number(b?.closingBalance ?? 0);
}
const row = (m: number, d: number) => prisma.dailyAttendance.findUnique({ where: { employeeId_date: { employeeId, date: day(m, d) } } });

beforeAll(async () => {
  const company = await prisma.company.findFirst({ where: { deletedAt: null }, orderBy: { id: 'asc' } });
  if (!company) throw new Error('No active company.');
  companyId = company.id;
  const adminRole = await prisma.role.findFirst({ where: { companyId, code: 'company-admin', isActive: true } });
  if (!adminRole) throw new Error('No company-admin role.');
  const adminUser = await prisma.user.findFirst({ where: { companyId, roleId: adminRole.id, isActive: true, deletedAt: null } });
  if (!adminUser) throw new Error('No admin user.');
  auth = { roleId: adminRole.id, userId: adminUser.id };

  for (const code of NEEDED_PERMISSIONS) {
    const permission = await prisma.permission.findUnique({ where: { code } });
    if (!permission) throw new Error(`Permission ${code} is not seeded.`);
    const existing = await prisma.rolePermission.findUnique({ where: { roleId_permissionId: { roleId: auth.roleId, permissionId: permission.id } } });
    if (!existing) tempGrantIds.push((await prisma.rolePermission.create({ data: { roleId: auth.roleId, permissionId: permission.id } })).id);
  }

  await prisma.leaveMaster.deleteMany({ where: { code: TYPE_CODE, leaveApplications: { none: {} } } });
  const type = await prisma.leaveMaster.create({ data: { code: TYPE_CODE, name: 'Test HR entry 2097', defaultAnnualDays: 12, accrualType: 'YEARLY', isPaid: true, halfDayAllowed: true } });
  typeId = type.id;

  employeeId = (await createTestEmployee(auth, { companyId, oldEmployeeCode: OLD_EMP_CODE, lastName: 'LeaveHr' })).id;
  await prisma.leaveBalance.create({ data: { employeeId, leaveMasterId: typeId, year: YEAR, openingBalance: 10, accrued: 0, availed: 0, closingBalance: 10 } });
});

afterAll(async () => {
  await prisma.dailyAttendance.deleteMany({ where: { employeeId } });
  await prisma.leaveApplication.deleteMany({ where: { employeeId } });
  await prisma.leaveBalance.deleteMany({ where: { employeeId } });
  await prisma.leaveTransaction.deleteMany({ where: { employeeId } });
  await prisma.monthlyAttendanceSummary.deleteMany({ where: { employeeId } });
  await prisma.auditLog.deleteMany({ where: { companyId, entityType: { in: ['LeaveApplication', 'LeaveBalance'] }, onBehalfOfEmpId: employeeId } });
  await prisma.leaveMaster.deleteMany({ where: { id: typeId } });
  if (tempGrantIds.length) await prisma.rolePermission.deleteMany({ where: { id: { in: tempGrantIds } } });
  await deleteTestEmployee(employeeId);
});

describe('entitlement override', () => {
  it('requires a reason', async () => {
    const res = await setEntitlement({ totalEntitlement: 15 });
    expect(res.status).toBe(400);
  });

  it('totalEntitlement 15 over opening 10 → adjusted +5, closing 15, ledger row', async () => {
    const res = await setEntitlement({ totalEntitlement: 15, reason: 'Joining grant' });
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(200);
    const body = await res.json();
    expect(body.adjusted).toBe(5);
    expect(body.closingBalance).toBe(15);
    const txn = await prisma.leaveTransaction.findFirst({ where: { employeeId, leaveMasterId: typeId, txnType: 'HR_ADJUSTMENT' } });
    expect(Number(txn?.days)).toBe(5);
  });
});

describe('HR entry + edit', () => {
  let appId: number;

  it('autoApprove lands approved: balance debited, Leave rows written, HR recorded', async () => {
    const res = await hrEnter({ fromDate: ymd(5, 6), toDate: ymd(5, 7), reason: 'hr keyed' });
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(201);
    const body = await res.json();
    appId = body.id;
    expect(body.status).toBe('approved');
    expect(body.entryMode).toBe('HR_ENTRY');
    expect(body.createdByUserId).toBe(auth.userId);
    expect(await balance()).toBe(13);
    expect((await row(5, 6))?.status).toBe('Leave');
    expect((await row(5, 7))?.status).toBe('Leave');
  });

  it('entitlement override refuses to go below what is already availed', async () => {
    const res = await setEntitlement({ totalEntitlement: 1, reason: 'try to undercut taken days' });
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toMatch(/Insufficient/);
    expect(await balance()).toBe(13); // unchanged
  });

  it('edit moves the leave: old days restored, new days debited, audited', async () => {
    const res = await hrEdit(appId, { fromDate: ymd(5, 13), toDate: ymd(5, 15), remark: 'wrong dates' });
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('approved');
    expect(body.entryMode).toBe('HR_EDIT');
    expect(Number(body.numberOfDays)).toBe(3);
    expect(await balance()).toBe(12);
    expect((await row(5, 6))?.status).not.toBe('Leave');
    expect((await row(5, 13))?.status).toBe('Leave');
    expect((await row(5, 15))?.status).toBe('Leave');
    const log = await prisma.auditLog.findFirst({ where: { entityType: 'LeaveApplication', entityId: appId, action: 'HR_EDIT' } });
    expect(log).not.toBeNull();
  });

  it('a refused edit (overlap) leaves the original leave intact', async () => {
    const other = await hrEnter({ fromDate: ymd(5, 20), toDate: ymd(5, 20) });
    expect(other.status).toBe(201);
    expect(await balance()).toBe(11);

    const res = await hrEdit(appId, { fromDate: ymd(5, 20), toDate: ymd(5, 20) });
    expect(res.status).toBe(409);
    const app = await prisma.leaveApplication.findUniqueOrThrow({ where: { id: appId } });
    expect(app.status).toBe('approved');
    expect(app.fromDate.toISOString().slice(0, 10)).toBe(ymd(5, 13));
    expect(Number(app.numberOfDays)).toBe(3);
    expect(await balance()).toBe(11);
    expect((await row(5, 13))?.status).toBe('Leave');
  });

  it('a refused edit (insufficient balance) leaves the original leave intact', async () => {
    await setEntitlement({ totalEntitlement: 4, reason: 'cut for test' });
    const before = await balance(); // 4 − 4 availed = 0
    expect(before).toBe(0);
    const res = await hrEdit(appId, { fromDate: ymd(5, 13), toDate: ymd(5, 17) }); // 5 days
    expect(res.status).toBe(400); // same status the submit path gives for a short balance
    const app = await prisma.leaveApplication.findUniqueOrThrow({ where: { id: appId } });
    expect(app.status).toBe('approved');
    expect(Number(app.numberOfDays)).toBe(3);
    expect(await balance()).toBe(0);
    expect((await row(5, 13))?.status).toBe('Leave');
  });

  it('edit to cancelled restores the balance and the days', async () => {
    const res = await hrEdit(appId, { status: 'cancelled' });
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(200);
    expect((await res.json()).status).toBe('cancelled');
    expect(await balance()).toBe(3);
    expect((await row(5, 13))?.status).not.toBe('Leave');
  });

  it('a cancelled record can be edited back to approved', async () => {
    const res = await hrEdit(appId, { status: 'approved', fromDate: ymd(5, 13), toDate: ymd(5, 14) });
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(200);
    expect((await res.json()).status).toBe('approved');
    expect(await balance()).toBe(1);
  });
});

describe('split to LOP (partial-day conversion)', () => {
  let appId: number;

  beforeAll(async () => {
    const lop = await prisma.leaveMaster.findFirst({ where: { code: 'LOP' } });
    if (!lop) {
      await prisma.leaveMaster.create({ data: { code: 'LOP', name: 'Loss of Pay', defaultAnnualDays: 0, accrualType: 'NONE', isPaid: false, halfDayAllowed: true, isActive: true } });
    }
    // Earlier describes in this file drained the balance down to 0/1 — top up.
    const r = await setEntitlement({ totalEntitlement: 20, reason: 'top up for split-to-lop tests' });
    expect(r.status, JSON.stringify(await r.clone().json())).toBe(200);
  });

  it('applies 4 days (ESS-equivalent via HR autoApprove)', async () => {
    const res = await hrEnter({ fromDate: ymd(5, 27), toDate: ymd(5, 30), reason: 'four day leave' }); // Mon 27 - Thu 30
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(201);
    const body = await res.json();
    appId = body.id;
    expect(Number(body.numberOfDays)).toBe(4);
  });

  it('lists the 4 linked days', async () => {
    const { GET } = await import('@/app/api/workforce/leave/applications/[id]/days/route');
    const res = await GET(req(`http://localhost/api/workforce/leave/applications/${appId}/days`), params(appId));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.length).toBe(4);
  });

  it('converts 2 of the 4 days to LOP: original shrinks to 2, new LOP app for 2, balance refunded for 2', async () => {
    const before = await balance();
    const { POST } = await import('@/app/api/workforce/leave/applications/[id]/split-to-lop/route');
    const res = await POST(
      req(`http://localhost/api/workforce/leave/applications/${appId}/split-to-lop`, { method: 'POST', body: { dates: [ymd(5, 27), ymd(5, 28)], reason: 'HR decided 2 days unpaid' } }),
      params(appId)
    );
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(200);
    const json = await res.json();
    expect(Number(json.original.numberOfDays)).toBe(2);
    expect(json.original.fromDate.slice(0, 10)).toBe(ymd(5, 29));
    expect(json.original.toDate.slice(0, 10)).toBe(ymd(5, 30));
    expect(Number(json.lopApplication.numberOfDays)).toBe(2);
    expect(json.lopApplication.status).toBe('approved');

    expect(await balance()).toBe(before + 2);
    expect((await row(5, 27))?.status).toBe('LOP');
    expect((await row(5, 28))?.status).toBe('LOP');
    expect((await row(5, 27))?.leaveApplicationId).toBe(json.lopApplication.id);
    expect((await row(5, 29))?.status).toBe('Leave');
    expect((await row(5, 29))?.leaveApplicationId).toBe(appId);

    const lopMaster = await prisma.leaveApplication.findUniqueOrThrow({ where: { id: json.lopApplication.id }, include: { leaveMaster: true } });
    expect(lopMaster.leaveMaster.code).toBe('LOP');
  });

  it('refuses selecting every remaining day (use Edit instead)', async () => {
    const { POST } = await import('@/app/api/workforce/leave/applications/[id]/split-to-lop/route');
    const res = await POST(
      req(`http://localhost/api/workforce/leave/applications/${appId}/split-to-lop`, { method: 'POST', body: { dates: [ymd(5, 29), ymd(5, 30)] } }),
      params(appId)
    );
    expect(res.status).toBe(400);
  });
});
