/**
 * Who may approve / reject a manual arrear. No database — prisma is mocked; the
 * approval chain engine itself runs for real.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

type Stage = { stageOrder: number; approverType: string; approverRoleId: number | null; approverUserId: number | null };
const s = vi.hoisted(() => ({
  arrear: {} as Record<string, unknown>,
  chain: [] as Stage[],
  hrRoles: [2, 9] as number[],
  hold: false,
  raced: false,
  updates: [] as Record<string, unknown>[],
  created: [] as Record<string, unknown>[],
  bell: [] as { recipientUserId: number; eventCode: string }[],
  reportingManagerId: null as number | null,
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    manualArrear: {
      findFirst: async ({ where }: { where: { id: number; companyId: number } }) => (where.id === s.arrear.id && where.companyId === 1 ? s.arrear : null),
      findMany: async () => [s.arrear],
      create: async ({ data }: { data: Record<string, unknown> }) => { s.created.push(data); return { id: 8, ...data }; },
      updateMany: async ({ data }: { data: Record<string, unknown> }) => {
        if (s.raced) return { count: 0 };
        s.updates.push(data);
        return { count: 1 };
      },
    },
    approvalChainConfig: { findMany: async () => s.chain },
    approvalFlowSetting: { findUnique: async () => (s.hold ? { status: 'HOLD' } : null) },
    employee: {
      findUnique: async () => ({ userId: 50, reportingManagerId: s.reportingManagerId, reportingManager: null, oldEmployeeCode: 'E99', firstName: 'Test', lastName: 'One' }),
    },
    role: { findMany: async () => [{ id: 1, name: 'Admin' }] },
    user: {
      findMany: async ({ where }: { where: { roleId?: number; role?: unknown; id?: unknown } }) =>
        where.id ? [{ id: 10, email: 'hr@x', employee: { firstName: 'Hr', lastName: 'One' } }] : where.roleId === 1 ? [{ id: 20 }] : [{ id: 10 }, { id: 11 }, { id: 50 }],
    },
    notificationInApp: { create: async ({ data }: { data: { recipientUserId: number; eventCode: string } }) => { s.bell.push(data); return { id: 1 }; } },
  },
}));
vi.mock('@/lib/rbac-employee', () => ({
  checkSpecificPermission: async (r: NextRequest) =>
    s.hrRoles.includes(Number(r.headers.get('x-role-id'))) ? null : new Response('{"error":"Forbidden"}', { status: 403 }),
}));
vi.mock('@/lib/companyScope', () => ({ getCompanyId: () => ({ companyId: 1 }), findEmployeeInCompany: async () => ({ id: 5 }) }));
vi.mock('@/lib/reportingManager', () => ({ resolveOwnEmployeeId: async () => null, isReportingManagerOf: async () => false, isManagerOfAnyLevel: async () => false }));

const { POST: approve } = await import('@/app/api/payroll/manual-arrears/[id]/approve/route');
const { POST: reject } = await import('@/app/api/payroll/manual-arrears/[id]/reject/route');
const { GET: list, POST: create } = await import('@/app/api/payroll/manual-arrears/route');

// HR role 2 (users 10, 11), Admin role 1 (user 20), no payroll permission role 3 (user 30).
const req = (user: number, role: number, body?: object) =>
  new NextRequest('http://x/a', {
    method: body ? 'POST' : 'GET',
    ...(body ? { body: JSON.stringify(body) } : {}),
    headers: { 'x-user-id': String(user), 'x-role-id': String(role) },
  });
const p = (id = 7) => ({ params: Promise.resolve({ id: String(id) }) });
const ADMIN: Stage = { stageOrder: 1, approverType: 'ROLE', approverRoleId: 1, approverUserId: null };
const USER30: Stage = { stageOrder: 2, approverType: 'SPECIFIC_USER', approverRoleId: null, approverUserId: 30 };

beforeEach(() => {
  s.arrear = { id: 7, companyId: 1, employeeId: 5, amount: 7200, status: 'PENDING', approvalStage: null, approvalHistory: null, createdByUserId: 10, approvedByUserId: null };
  s.chain = []; s.hold = false; s.raced = false; s.reportingManagerId = null;
  s.updates.length = 0; s.created.length = 0; s.bell.length = 0;
});

describe('no approvers set on the master', () => {
  it('whoever added it cannot approve or reject it', async () => {
    expect((await approve(req(10, 2, {}), p())).status).toBe(403);
    expect((await reject(req(10, 2, { reason: 'x' }), p())).status).toBe(403);
    expect(s.updates).toEqual([]);
  });
  it('another HR person can approve, and the adder is told', async () => {
    expect((await approve(req(11, 2, {}), p())).status).toBe(200);
    expect(s.updates[0]).toMatchObject({ status: 'APPROVED', approvedByUserId: 11 });
    expect(s.bell).toMatchObject([{ recipientUserId: 10, eventCode: 'MANUAL_ARREAR_APPROVED' }]);
  });
  it('someone without the payroll permission cannot', async () => {
    expect((await approve(req(30, 3, {}), p())).status).toBe(403);
  });
  it('nobody approves an arrear of their own', async () => {
    expect((await approve(req(50, 2, {}), p())).status).toBe(403);
  });
});

describe('Admin set as the approver', () => {
  beforeEach(() => { s.chain = [ADMIN]; s.arrear.approvalStage = 1; });
  it('HR cannot approve, Admin can', async () => {
    expect((await approve(req(11, 2, {}), p())).status).toBe(403);
    expect((await approve(req(20, 1, {}), p())).status).toBe(200);
    expect(s.updates).toHaveLength(1);
    expect(s.updates[0]).toMatchObject({ status: 'APPROVED', approvedByUserId: 20 });
  });
  it('HR cannot reject; Admin can, with the reason and their name kept', async () => {
    expect((await reject(req(11, 2, { reason: 'no' }), p())).status).toBe(403);
    expect((await reject(req(20, 1, { reason: 'Wrong amount' }), p())).status).toBe(200);
    expect(s.updates[0]).toMatchObject({ status: 'REJECTED', rejectReason: 'Wrong amount' });
    expect(JSON.parse(s.updates[0].approvalHistory as string)[0]).toMatchObject({ action: 'rejected', userId: 20 });
    expect(s.bell).toMatchObject([{ recipientUserId: 10, eventCode: 'MANUAL_ARREAR_REJECTED' }]);
  });
  it('an arrear added before the approver was set also goes to Admin', async () => {
    s.arrear.approvalStage = null;
    expect((await approve(req(11, 2, {}), p())).status).toBe(403);
    expect((await approve(req(20, 1, {}), p())).status).toBe(200);
  });
  it('an arrear waiting on an approver that was removed goes to Admin, not back to HR', async () => {
    s.arrear.approvalStage = 4;
    expect((await approve(req(11, 2, {}), p())).status).toBe(403);
  });
  it('an Admin who added it cannot approve it', async () => {
    s.arrear.createdByUserId = 20;
    expect((await approve(req(20, 1, {}), p())).status).toBe(403);
  });
  it('a second approver is asked next, and only then is it approved', async () => {
    s.chain = [ADMIN, USER30];
    const first = await (await approve(req(20, 1, {}), p())).json();
    expect(first).toMatchObject({ status: 'PENDING', message: 'Approved, forwarded to Approver 2' });
    expect(s.updates[0]).toMatchObject({ approvalStage: 2 });
    expect(s.updates[0]).not.toHaveProperty('status');
    expect(s.bell).toMatchObject([{ recipientUserId: 30, eventCode: 'MANUAL_ARREAR_PENDING' }]);
    Object.assign(s.arrear, s.updates[0]);
    expect((await approve(req(20, 1, {}), p())).status).toBe(403);
    expect((await approve(req(30, 3, {}), p())).status).toBe(200);
    expect(JSON.parse(s.updates[1].approvalHistory as string).map((h: { userId: number }) => h.userId)).toEqual([20, 30]);
  });
});

describe('guards', () => {
  it('decided in between → 409, nobody told', async () => {
    s.raced = true;
    expect((await approve(req(11, 2, {}), p())).status).toBe(409);
    expect(s.bell).toEqual([]);
  });
  it('already decided → 409; another company’s or unknown → 404; no reason → 400', async () => {
    s.arrear.status = 'APPROVED';
    expect((await approve(req(11, 2, {}), p())).status).toBe(409);
    expect((await approve(req(11, 2, {}), p(99))).status).toBe(404);
    expect((await reject(req(11, 2, {}), p())).status).toBe(400);
  });
});

describe('adding', () => {
  const body = { employeeId: 5, arrearType: 'DEDUCTION_REVERSAL', amount: 7200, arrearYear: 2026, arrearMonth: 10 };
  it('starts at the first approver and tells them', async () => {
    s.chain = [ADMIN];
    expect((await create(req(10, 2, body))).status).toBe(201);
    expect(s.created[0]).toMatchObject({ approvalStage: 1, createdByUserId: 10 });
    expect(s.bell.map((b) => b.recipientUserId)).toEqual([20]);
  });
  it('with no approvers set, tells the other HR people — not the adder, not the employee', async () => {
    await create(req(10, 2, body));
    expect(s.created[0]).toMatchObject({ approvalStage: null });
    expect(s.bell.map((b) => b.recipientUserId)).toEqual([11]);
  });
  it('is refused while the flow is blocked', async () => {
    s.hold = true;
    expect((await create(req(10, 2, body))).status).toBe(403);
    expect(s.created).toEqual([]);
  });
});

describe('list', () => {
  const rows = async (user: number, role: number) => (await list(req(user, role))).json();
  it('shows who it waits for, and Approve only to that person', async () => {
    s.chain = [ADMIN]; s.arrear.approvalStage = 1;
    expect((await rows(10, 2)).data[0]).toMatchObject({ waitingFor: 'Admin', canAct: false, addedBy: 'Hr One' });
    expect((await rows(20, 1)).data[0]).toMatchObject({ canAct: true });
    expect((await rows(10, 2)).canManage).toBe(true);
  });
  it('does not send the raw history', async () => {
    expect((await rows(10, 2)).data[0]).not.toHaveProperty('approvalHistory');
  });
  it('a named approver without payroll access sees only what waits for them', async () => {
    s.chain = [{ ...USER30, stageOrder: 1 }]; s.arrear.approvalStage = 1;
    expect(await rows(30, 3)).toMatchObject({ canManage: false, data: [{ id: 7, canAct: true }] });
    expect((await list(req(31, 3))).status).toBe(403);
  });
});
