/** Admin list of requests waiting for a Reporting Manager: admin only, company scoped, never listed twice. */

import { beforeEach, describe, expect, it, vi } from 'vitest';

type Args = { where?: Record<string, unknown> };
const db = vi.hoisted(() => ({
  rows: {} as Record<string, unknown[]>,
  calls: [] as { model: string; args: { where?: Record<string, unknown> } }[],
}));
const inboxMock = vi.hoisted(() => vi.fn(async () => ({ data: [] as { id: number }[], total: 0 })));

vi.mock('@/lib/prisma', () => ({
  prisma: new Proxy({}, {
    get: (_t, model: string) => ({
      findMany: async (args: Args) => { db.calls.push({ model, args }); return db.rows[model] ?? []; },
      findFirst: async (args: Args) => { db.calls.push({ model: `${model}.findFirst`, args }); return (db.rows[`${model}.findFirst`] ?? [])[0] ?? null; },
      // Approver changes (2026-11-29): comp-off policy, change trail — none in these cases.
      findUnique: async () => null,
    }),
  }),
}));
vi.mock('./platform/workflow/engine', () => ({ inbox: inboxMock }));
vi.mock('./otPayable', () => ({ loadOtPlanLite: async () => null, otPayLimits: (m: number) => ({ payable: m, max: m }) }));

import { NextRequest } from 'next/server';
import { GET } from '@/app/api/approvals/waiting-manager/route';
import { WAITING_FLOWS, listWaitingForManager } from './waitingManager';

const COMPANY = 7;
const admin = { userId: 10, employeeId: 100 };
const boss = { id: 55, firstName: 'Ravi', lastName: 'K', isActive: true, deletedAt: null };
const uma = { id: 123, employeeCode: 'EMP123', oldEmployeeCode: 'E123', firstName: 'UMA', lastName: 'S', reportingManagerId: 55, reportingManager: boss };
const leave = (over: Record<string, unknown> = {}) => ({
  id: 1, employee: uma, leaveMaster: { name: 'Casual Leave' }, numberOfDays: '1', fromDate: new Date('2026-12-01'), toDate: new Date('2026-12-01'),
  reason: 'personal', appliedAt: new Date('2026-11-25'), ...over,
});
const stage = (stageOrder: number, approverType: string) => ({ stageOrder, approverType, approverRoleId: null, approverUserId: null });
const whereOf = (model: string) => db.calls.find((c) => c.model === model)?.args.where;

const call = (headers: Record<string, string>, query = 'flow=LEAVE') =>
  GET(new NextRequest(`http://localhost/api/approvals/waiting-manager?${query}`, { headers }));
const session = (roleCode: string, extra: Record<string, string> = {}) => ({ 'x-user-id': '10', 'x-role-id': '3', 'x-role-code': roleCode, 'x-company-id': String(COMPANY), ...extra });

beforeEach(() => {
  db.rows = {};
  db.calls.length = 0;
  inboxMock.mockClear();
  inboxMock.mockResolvedValue({ data: [], total: 0 });
});

describe('GET /api/approvals/waiting-manager', () => {
  it.each(['hr-admin', 'employee', 'reporting-manager', ''])('refuses %s without reading any request', async (role) => {
    const res = await call(session(role));
    expect(res.status).toBe(403);
    expect(db.calls).toHaveLength(0);
  });

  it('refuses a request with no signed-in user', async () => {
    expect((await call({ 'x-role-code': 'company-admin' })).status).toBe(401);
    expect(db.calls).toHaveLength(0);
  });

  it('answers Company Admin with the manager each request waits for', async () => {
    db.rows.leaveApplication = [leave()];
    const res = await call(session('company-admin'));
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data).toEqual([expect.objectContaining({ id: 1, employeeCode: 'E123', employeeName: 'UMA S', managerName: 'Ravi K', detail: 'CL — Casual Leave · 1 day', fromDate: '2026-12-01' })]);
  });

  it('answers the super admin for the company in the session only', async () => {
    expect((await call(session('', { 'x-is-superadmin': 'true' }))).status).toBe(200);
    expect(whereOf('leaveApplication')).toMatchObject({ employee: { companyId: COMPANY } });
    expect((await call({ 'x-user-id': '10', 'x-is-superadmin': 'true' })).status).toBe(401); // no company in session
  });

  it('takes the company from the session, never from the address', async () => {
    await call(session('company-admin'), 'flow=LEAVE&companyId=99');
    expect(JSON.stringify(db.calls.map((c) => c.args.where))).not.toContain('99');
  });

  it('refuses an unknown flow', async () => {
    expect((await call(session('company-admin'), 'flow=PAYROLL_RUN')).status).toBe(400);
    expect((await call(session('company-admin'), 'flow=__proto__')).status).toBe(400);
  });
});

describe('listWaitingForManager', () => {
  it.each(WAITING_FLOWS)('%s: every query is limited to the company', async (flow) => {
    db.rows.approvalChainConfig = [stage(1, 'REPORTING_MANAGER'), stage(2, 'HR')];
    await listWaitingForManager(COMPANY, flow, admin);
    expect(db.calls.length).toBeGreaterThan(0);
    for (const c of db.calls) expect(JSON.stringify(c.args.where), c.model).toContain(`"companyId":${COMPANY}`);
  });

  it("leaves out the admin's own team but keeps employees with no manager", async () => {
    await listWaitingForManager(COMPANY, 'LEAVE', admin);
    expect(whereOf('leaveApplication')).toMatchObject({
      status: 'pending_manager',
      employee: { companyId: COMPANY, deletedAt: null, OR: [{ reportingManagerId: null }, { reportingManagerId: { not: 100 } }] },
    });
  });

  it('keeps everyone when the admin has no employee record, or asks for names only', async () => {
    await listWaitingForManager(COMPANY, 'LEAVE', { ...admin, employeeId: null });
    expect(whereOf('leaveApplication')?.employee).toEqual({ companyId: COMPANY, deletedAt: null });
    db.calls.length = 0;
    await listWaitingForManager(COMPANY, 'LEAVE', admin, { includeOwn: true });
    expect(whereOf('leaveApplication')?.employee).toEqual({ companyId: COMPANY, deletedAt: null });
  });

  it('leaves out requests at a stage the approval chain gives to someone other than the manager', async () => {
    db.rows.approvalChainConfig = [stage(1, 'REPORTING_MANAGER'), stage(2, 'HR'), stage(3, 'ROLE')];
    await listWaitingForManager(COMPANY, 'LEAVE', admin);
    expect(whereOf('leaveApplication')).toMatchObject({ OR: [{ approvalStage: null }, { approvalStage: { notIn: [2, 3] } }] });
  });

  it('flags a missing or deactivated manager', async () => {
    db.rows.leaveApplication = [
      leave({ id: 1, employee: { ...uma, reportingManagerId: null, reportingManager: null } }),
      leave({ id: 2, employee: { ...uma, reportingManager: { ...boss, isActive: false } } }),
    ];
    const rows = await listWaitingForManager(COMPANY, 'LEAVE', admin);
    expect(rows[0]).toMatchObject({ managerName: null, managerInactive: false });
    expect(rows[1]).toMatchObject({ managerName: 'Ravi K', managerInactive: true });
  });

  it.each(['LOAN', 'COMP_OFF', 'OT_CONVERSION', 'LOM', 'TRAINING_NOMINATION', 'TRAINING', 'TRAINING_EXTERNAL'] as const)(
    '%s: no manager stage unless Masters > Approval Chain sets one', async (flow) => {
      db.rows.approvalChainConfig = [stage(1, 'HR')];
      expect(await listWaitingForManager(COMPANY, flow, admin)).toEqual([]);
      expect(db.calls.map((c) => c.model)).toEqual(['approvalChainConfig']);
    }
  );

  it('Loan: follows the manager stage set on the approval chain', async () => {
    db.rows.approvalChainConfig = [stage(1, 'HR'), stage(2, 'REPORTING_MANAGER')];
    await listWaitingForManager(COMPANY, 'LOAN', admin);
    expect(whereOf('loan')).toMatchObject({ companyId: COMPANY, status: 'pending', approvalStage: { in: [2] } });
  });

  it('Shift change: with no chain every pending request waits for the manager, own team included', async () => {
    await listWaitingForManager(COMPANY, 'SHIFT_CHANGE', admin);
    expect(whereOf('shiftChangeRequest')).toEqual({ status: 'pending', employee: { companyId: COMPANY, deletedAt: null } });
    db.calls.length = 0;
    db.rows.approvalChainConfig = [stage(1, 'REPORTING_MANAGER'), stage(2, 'HR')];
    await listWaitingForManager(COMPANY, 'SHIFT_CHANGE', admin);
    expect(whereOf('shiftChangeRequest')).toMatchObject({ currentStageOrder: { in: [1] } });
  });

  it('OT: attendance days and employee claims keep separate row keys; days that pay nothing are left out', async () => {
    const d = { id: 5, date: new Date('2026-11-20'), employeeId: 123, employee: uma, shiftMaster: null, isWeeklyOffWorked: false, isHolidayWorked: false, otApprovalStatus: 'pending_manager', otApprovalStage: 1 };
    db.rows.dailyAttendance = [{ ...d, otMinutesCalculated: 90 }, { ...d, id: 6, otMinutesCalculated: 0 }, { ...d, id: 7, otMinutesCalculated: 0, isWeeklyOffWorked: true }];
    db.rows.oTRequest = [{ id: 5, date: new Date('2026-11-21'), requestedMinutes: 60, reason: 'x', appliedAt: new Date('2026-11-21'), employee: uma, employeeId: 123, status: 'pending_manager', approvalStage: 1 }];
    db.rows.approvalChainConfig = [stage(1, 'REPORTING_MANAGER')];
    const rows = await listWaitingForManager(COMPANY, 'OT', admin);
    expect(rows.map((r) => [r.key, r.detail])).toEqual([['5', 'OT Pay 1h 30m'], ['7', 'Comp-Off day'], ['request-5', 'OT claim 1h 00m']]);
  });

  it('OT: with no approval flow set nothing waits for a manager', async () => {
    db.rows.dailyAttendance = [{ id: 5, date: new Date('2026-11-20'), employeeId: 123, employee: uma, shiftMaster: null, isWeeklyOffWorked: false, isHolidayWorked: false, otMinutesCalculated: 90 }];
    db.rows.oTRequest = [{ id: 5, date: new Date('2026-11-21'), requestedMinutes: 60, reason: 'x', appliedAt: new Date('2026-11-21'), employee: uma }];
    expect(await listWaitingForManager(COMPANY, 'OT', admin)).toEqual([]);
  });

  describe('Transfer / Promotion / Designation Change', () => {
    const request = (id: number, currentLevel = 1) => ({
      id, currentLevel, requestNo: `T/${id}`, title: 'Transfer', subjectEmpId: 123, requesterEmpId: 1, submittedAt: new Date('2026-11-20'), payloadJson: '{"effectiveFrom":"2026-12-01"}',
    });
    const slot = (requestId: number, approverRef: string, levelNo = 1, resolvedEmpId: number | null = 55) => ({ requestId, levelNo, approverRef, resolvedEmpId, status: 'Pending' });

    it('lists only requests whose current level waits for a manager, with the resolved name', async () => {
      db.rows.workflowRequest = [request(1), request(2, 2), request(3)];
      db.rows.workflowSlot = [slot(1, 'SUBJECT_MANAGER_L1'), slot(2, 'SUBJECT_MANAGER_L1', 1), slot(2, 'hr-admin', 2), slot(3, 'hr-admin')];
      db.rows.employee = [uma, boss];
      const rows = await listWaitingForManager(COMPANY, 'EMP_TRANSFER', admin);
      expect(rows).toEqual([expect.objectContaining({ id: 1, managerName: 'Ravi K', employeeName: 'UMA S', fromDate: '2026-12-01' })]);
      expect(whereOf('workflowRequest')).toMatchObject({ currentStatus: 'Pending Approval', requestTypeCode: 'EMP_TRANSFER' });
    });

    it("does not repeat what is already in the admin's own inbox", async () => {
      db.rows.workflowRequest = [request(1), request(2)];
      db.rows.workflowSlot = [slot(1, 'SUBJECT_MANAGER_L1'), slot(2, 'REQUESTER_MANAGER_L1')];
      db.rows.employee = [uma, boss];
      inboxMock.mockResolvedValue({ data: [{ id: 2 }], total: 1 });
      expect((await listWaitingForManager(COMPANY, 'EMP_TRANSFER', admin)).map((r) => r.id)).toEqual([1]);
    });
  });
});
