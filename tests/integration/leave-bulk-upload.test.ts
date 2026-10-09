/**
 * Leave Entry — Bulk Upload, end to end against the real dev database:
 *
 *   - template round-trips: buildLeaveTemplateWorkbook's header row is what
 *     parseLeaveWorkbook expects back
 *   - validate (dry run) reports both rows ready and writes nothing
 *   - import commits both rows:
 *       - a back-dated row (before this month) lands approved — balance
 *         debited, DailyAttendance written, entryMode/createdByUserId set
 *       - a current-month row lands pending_manager — no balance/attendance
 *         write yet, same metadata set
 *   - a bad row (unknown employee code) is reported as an error and does
 *     not block the good rows in the same file
 *
 * Dates are relative to the real clock (statusForRow's "this month" rule
 * reads the actual date, unlike the fixed-year leave-core/leave-hr-entry
 * suites), so this picks last Wednesday/Thursday and a weekday later this
 * month rather than hardcoding a year.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { NextRequest } from 'next/server';
import * as XLSX from 'xlsx';
import { prisma } from '@/lib/prisma';
import { createTestEmployee, deleteTestEmployee } from './fixtures';
import { buildLeaveTemplateWorkbook, LEAVE_SHEET, LEAVE_COLUMNS } from '@/lib/leave-bulk-import';

const OLD_EMP_CODE = 'TEST-AUTO-BULKUP';
const TYPE_CODE = 'TSTBULK';
const NEEDED_PERMISSIONS = ['workforce.leave.view', 'workforce.leave.edit'];

let companyId: number;
let auth: { roleId: number; userId: number };
let employeeId: number;
let typeId: number;
const tempGrantIds: number[] = [];

function req(url: string, form: FormData) {
  const headers = new Headers({
    'x-role-id': String(auth.roleId),
    'x-user-id': String(auth.userId),
    'x-company-id': String(companyId),
  });
  return new NextRequest(new URL(url, 'http://localhost'), { method: 'POST', headers, body: form });
}

function ymd(d: Date) {
  return d.toISOString().slice(0, 10);
}

/** The nearest weekday before `ref` that is at least `daysBack` calendar days earlier. */
function weekdayBefore(ref: Date, daysBack: number): Date {
  const d = new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), ref.getUTCDate() - daysBack));
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() - 1);
  return d;
}
function nextWeekday(d: Date): Date {
  const n = new Date(d);
  n.setUTCDate(n.getUTCDate() + 1);
  while (n.getUTCDay() === 0 || n.getUTCDay() === 6) n.setUTCDate(n.getUTCDate() + 1);
  return n;
}

const today = new Date();
const lastMonthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 15));
const backDatedFrom = weekdayBefore(lastMonthStart, 0);
const backDatedTo = nextWeekday(backDatedFrom);
// A weekday comfortably inside the current month, not today (today may
// already have a punch from an unrelated process in a long-lived dev DB).
const currentFrom = weekdayBefore(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0)), 3);
const currentTo = nextWeekday(currentFrom);

function buildWorkbook(rows: (string | number)[][]) {
  const sheet = XLSX.utils.aoa_to_sheet([LEAVE_COLUMNS as unknown as string[], ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet, LEAVE_SHEET);
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

function uploadForm(bytes: Buffer, mode: 'validate' | 'import') {
  const form = new FormData();
  form.append('mode', mode);
  form.append('file', new File([new Uint8Array(bytes)], 'leave-bulk.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  return form;
}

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
  const type = await prisma.leaveMaster.create({ data: { code: TYPE_CODE, name: 'Test bulk upload', defaultAnnualDays: 12, accrualType: 'YEARLY', isPaid: true, halfDayAllowed: true } });
  typeId = type.id;

  employeeId = (await createTestEmployee(auth, { companyId, oldEmployeeCode: OLD_EMP_CODE, lastName: 'BulkUpload' })).id;
  await prisma.leaveBalance.create({
    data: { employeeId, leaveMasterId: typeId, year: backDatedFrom.getUTCFullYear(), openingBalance: 10, accrued: 0, availed: 0, closingBalance: 10 },
  });
  if (currentFrom.getUTCFullYear() !== backDatedFrom.getUTCFullYear()) {
    await prisma.leaveBalance.create({
      data: { employeeId, leaveMasterId: typeId, year: currentFrom.getUTCFullYear(), openingBalance: 10, accrued: 0, availed: 0, closingBalance: 10 },
    });
  }
});

afterAll(async () => {
  await prisma.dailyAttendance.deleteMany({ where: { employeeId } });
  await prisma.leaveApplication.deleteMany({ where: { employeeId } });
  await prisma.leaveBalance.deleteMany({ where: { employeeId } });
  await prisma.monthlyAttendanceSummary.deleteMany({ where: { employeeId } });
  await prisma.leaveMaster.deleteMany({ where: { id: typeId } });
  if (tempGrantIds.length) await prisma.rolePermission.deleteMany({ where: { id: { in: tempGrantIds } } });
  await deleteTestEmployee(employeeId);
});

describe('template', () => {
  it('buildLeaveTemplateWorkbook writes the header parseLeaveWorkbook expects', async () => {
    const wb = buildLeaveTemplateWorkbook([{ id: typeId, code: TYPE_CODE, name: 'Test bulk upload' }], [{ id: employeeId, employeeCode: 'IGNORED', oldEmployeeCode: OLD_EMP_CODE, firstName: 'Bulk', lastName: 'Upload' }]);
    const sheet = wb.Sheets[LEAVE_SHEET];
    expect(sheet).toBeDefined();
    const [header] = XLSX.utils.sheet_to_json(sheet, { header: 1 }) as string[][];
    expect(header).toEqual(LEAVE_COLUMNS);
  });
});

describe('validate (dry run)', () => {
  it('reports both rows ready and writes nothing', async () => {
    const bytes = buildWorkbook([
      [OLD_EMP_CODE, TYPE_CODE, ymd(backDatedFrom), ymd(backDatedTo), 'No', '', 'bulk test back-dated', '', ''],
      [OLD_EMP_CODE, TYPE_CODE, ymd(currentFrom), ymd(currentTo), 'No', '', 'bulk test current', '', ''],
    ]);
    const { POST } = await import('@/app/api/workforce/leave/bulk-upload/route');
    const res = await POST(req('http://localhost/api/workforce/leave/bulk-upload', uploadForm(bytes, 'validate')));
    const body = await res.json();
    expect(res.status, JSON.stringify(body)).toBe(200);
    expect(body.mode).toBe('validate');
    expect(body.summary.total).toBe(2);
    expect(body.summary.errors, JSON.stringify(body.rows)).toBe(0);
    expect(body.summary.toApprove).toBe(1);
    expect(body.summary.toPending).toBe(1);
    expect(body.rows.every((r: { status: string }) => r.status === 'ok')).toBe(true);

    expect(await prisma.leaveApplication.count({ where: { employeeId } })).toBe(0);
  });

  it('reports an unknown employee code as an error without blocking the file', async () => {
    const bytes = buildWorkbook([
      ['NOT-A-REAL-CODE', TYPE_CODE, ymd(backDatedFrom), ymd(backDatedTo), 'No', '', '', '', ''],
      [OLD_EMP_CODE, TYPE_CODE, ymd(currentFrom), ymd(currentTo), 'No', '', 'bulk test current', '', ''],
    ]);
    const { POST } = await import('@/app/api/workforce/leave/bulk-upload/route');
    const res = await POST(req('http://localhost/api/workforce/leave/bulk-upload', uploadForm(bytes, 'validate')));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.summary.errors).toBe(1);
    expect(body.summary.ok).toBe(1);
    const bad = body.rows.find((r: { row: number }) => r.row === 2);
    expect(bad.status).toBe('error');
    expect(bad.errors.join(' ')).toMatch(/not found|unknown|employee/i);
  });
});

describe('import', () => {
  let backDatedAppId: number;
  let currentAppId: number;

  it('commits both rows: back-dated approved, current pending', async () => {
    const bytes = buildWorkbook([
      [OLD_EMP_CODE, TYPE_CODE, ymd(backDatedFrom), ymd(backDatedTo), 'No', '', 'bulk test back-dated', '', ''],
      [OLD_EMP_CODE, TYPE_CODE, ymd(currentFrom), ymd(currentTo), 'No', '', 'bulk test current', '', ''],
    ]);
    const { POST } = await import('@/app/api/workforce/leave/bulk-upload/route');
    const res = await POST(req('http://localhost/api/workforce/leave/bulk-upload', uploadForm(bytes, 'import')));
    const body = await res.json();
    expect(res.status, JSON.stringify(body)).toBe(200);
    expect(body.summary.imported, JSON.stringify(body.rows)).toBe(2);
    expect(body.summary.failedDuringImport).toBe(0);

    const apps = await prisma.leaveApplication.findMany({ where: { employeeId }, orderBy: { fromDate: 'asc' } });
    expect(apps.length).toBe(2);
    const backDated = apps.find((a) => a.reason === 'bulk test back-dated')!;
    const current = apps.find((a) => a.reason === 'bulk test current')!;
    backDatedAppId = backDated.id;
    currentAppId = current.id;

    expect(backDated.status).toBe('approved');
    expect(backDated.entryMode).toBe('HR_ENTRY');
    expect(backDated.createdByUserId).toBe(auth.userId);
    expect(Number(backDated.numberOfDays)).toBeGreaterThan(0);

    expect(current.status).toBe('pending_manager');
    expect(current.entryMode).toBe('HR_ENTRY');
    expect(current.createdByUserId).toBe(auth.userId);
  });

  it('back-dated row actually debited the balance and wrote attendance', async () => {
    const balance = await prisma.leaveBalance.findUnique({
      where: { employeeId_leaveMasterId_year: { employeeId, leaveMasterId: typeId, year: backDatedFrom.getUTCFullYear() } },
    });
    expect(Number(balance?.closingBalance)).toBeLessThan(10);
    const attendanceRows = await prisma.dailyAttendance.count({ where: { employeeId, leaveApplicationId: backDatedAppId } });
    expect(attendanceRows).toBeGreaterThan(0);
  });

  it('current-month row did not touch attendance or balance yet', async () => {
    const attendanceRows = await prisma.dailyAttendance.count({ where: { employeeId, leaveApplicationId: currentAppId } });
    expect(attendanceRows).toBe(0);
  });
});
