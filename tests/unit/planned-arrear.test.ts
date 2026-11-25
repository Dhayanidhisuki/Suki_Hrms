/**
 * Salary arrears: the estimate shown to the approver, the planned payment month
 * and no applying of your own arrear. No database — prisma is mocked.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

type Run = { id: number; year: number; month: number; status: string; lines: Record<string, unknown>[] };
const line = (gross: number, extra: Record<string, unknown> = {}) => ({
  grossEarnings: gross, payableDays: 30, totalWorkingDays: 30, pfApplicable: true, esiApplicable: true, ...extra,
});
const s = vi.hoisted(() => ({
  request: {} as Record<string, unknown>,
  arrear: {} as Record<string, unknown>,
  runs: [] as Run[],
  perm: true,
  ownUser: 50,
  step: { kind: 'final' } as Record<string, unknown>,
  requestUpdates: [] as Record<string, unknown>[],
  arrearWrites: [] as Record<string, unknown>[],
  lineUpdates: 0,
  plannedWhere: null as unknown,
}));

vi.mock('@/lib/prisma', () => {
  const prisma: Record<string, unknown> = {
    salaryRevisionRequest: {
      findFirst: async ({ where }: { where: { id: number; companyId: number } }) => (where.id === 1 && where.companyId === 1 ? s.request : null),
      findUnique: async () => s.request,
      findUniqueOrThrow: async () => s.request,
      update: async ({ data }: { data: Record<string, unknown> }) => { s.requestUpdates.push(data); Object.assign(s.request, data); return s.request; },
    },
    salaryArrear: {
      findFirst: async ({ where }: { where: { id: number } }) => (where.id === 7 ? s.arrear : null),
      findUnique: async () => null,
      findUniqueOrThrow: async () => s.arrear,
      findMany: async ({ where }: { where: unknown }) => { s.plannedWhere = where; return [{ netArrearTotal: 8460 }, { netArrearTotal: 1540 }]; },
      create: async ({ data }: { data: Record<string, unknown> }) => { s.arrearWrites.push(data); return { id: 7 }; },
      update: async ({ data }: { data: Record<string, unknown> }) => { s.arrearWrites.push(data); return s.arrear; },
    },
    payrollRun: {
      // calculate: from the effective month on, in the statuses asked for
      findMany: async ({ where }: { where: { status: { in: string[] } } }) => s.runs.filter((r) => where.status.in.includes(r.status)),
      findFirst: async ({ where }: { where: { id?: number; year?: number; month?: number } }) =>
        s.runs.find((r) => (where.id != null ? r.id === where.id : r.year === where.year && r.month === where.month)) ?? null,
      findUnique: async ({ where }: { where: { id: number } }) => s.runs.find((r) => r.id === where.id) ?? null,
    },
    pfRate: { findFirst: async () => ({ wageCeilingMonthly: 15000, employeeContributionRate: 12 }) },
    esiRate: { findFirst: async () => ({ wageCeilingMonthly: 21000, employeeContributionRate: 0.75 }) },
    jobInfo: { findFirst: async () => ({ pfRestrictionAmount: null }) },
    employee: { findUnique: async () => ({ userId: s.ownUser }) },
    payrollLine: { findUnique: async () => ({ id: 3, otherEarningsTotal: 0, otherDeductionsTotal: 0, netSalary: 20000 }), update: async () => { s.lineUpdates++; return {}; } },
    salaryComponent: { findUniqueOrThrow: async () => ({ id: 9 }) },
    payrollLineComponent: { create: async () => ({}) },
  };
  prisma.$transaction = async (arg: unknown) => (typeof arg === 'function' ? (arg as (tx: unknown) => unknown)(prisma) : Promise.all(arg as Promise<unknown>[]));
  return { prisma };
});
vi.mock('@/lib/rbac-employee', () => ({ checkSpecificPermission: async () => (s.perm ? null : new Response('{"error":"Forbidden"}', { status: 403 })) }));
vi.mock('@/lib/companyScope', () => ({ getCompanyId: () => ({ companyId: 1 }) }));
vi.mock('@/lib/approvalChainEngine', () => ({ decideChainApproval: async () => s.step }));
vi.mock('@/lib/salaryRevisionChain', () => ({ REVISION_PENDING_STATUSES: ['PENDING_MANAGER', 'PENDING_HR'], revisionStatusForStage: async () => 'PENDING_HR' }));
vi.mock('@/lib/salaryRevisioning', () => ({ applySalaryRevision: async () => ({ id: 77 }) }));
vi.mock('@/lib/activity-log', () => ({ logActivity: async () => undefined }));
vi.mock('@/lib/reportingManager', () => ({ resolveOwnEmployeeId: async () => null, isManagerOfAnyLevel: async () => false }));

const { POST: approve } = await import('@/app/api/payroll/revisions/[id]/approve/route');
const { GET: estimate } = await import('@/app/api/payroll/revisions/[id]/arrear-estimate/route');
const { PATCH: plan } = await import('@/app/api/payroll/arrears/[id]/planned-month/route');
const { GET: planned } = await import('@/app/api/payroll/arrears/planned/route');
const { POST: apply } = await import('@/app/api/payroll/arrears/[id]/apply/route');

const req = (body?: object, method = 'POST', user = 10, url = 'http://x/a') =>
  new NextRequest(url, { method, ...(body ? { body: JSON.stringify(body) } : {}), headers: { 'x-user-id': String(user), 'x-role-id': '2' } });
const p = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });
const JAN = { year: 2027, month: 1 };

beforeEach(() => {
  s.request = { id: 1, companyId: 1, employeeId: 5, status: 'PENDING_HR', approvalStage: 1, effectiveFrom: new Date('2026-09-01T00:00:00Z'), currentGross: 22008, revisedGross: 27008, appliedRevisionId: null, components: [], plannedArrearYear: null, plannedArrearMonth: null };
  s.arrear = { id: 7, companyId: 1, employeeId: 5, status: 'CALCULATED', salaryRevisionRequestId: 1, grossArrearTotal: 10000, pfArrearTotal: 0, esiArrearTotal: 0, get salaryRevisionRequest() { return s.request; } };
  s.runs = [
    { id: 9, year: 2026, month: 9, status: 'LOCKED', lines: [line(22008)] },
    { id: 10, year: 2026, month: 10, status: 'APPROVED', lines: [line(22008)] },
    { id: 12, year: 2026, month: 12, status: 'CALCULATED', lines: [] },
    { id: 13, year: 2027, month: 1, status: 'CALCULATED', lines: [] },
  ];
  s.perm = true; s.ownUser = 50; s.step = { kind: 'final' }; s.lineUpdates = 0;
  s.requestUpdates.length = 0; s.arrearWrites.length = 0;
});

describe('estimate before approving', () => {
  const get = async () => (await estimate(req(undefined, 'GET'), p(1))).json();
  it('Sep + Oct at 5,000 each = 10,000; nothing is saved', async () => {
    const json = await get();
    expect(json).toMatchObject({ netArrearTotal: 10000, grossArrearTotal: 10000, pfArrearTotal: 0, esiArrearTotal: 0, plannedArrear: null });
    expect(json.months.map((m: { month: number; netArrear: number }) => [m.month, m.netArrear])).toEqual([[9, 5000], [10, 5000]]);
    expect([s.requestUpdates.length, s.arrearWrites.length]).toEqual([0, 0]);
  });
  it('LOP days reduce it', async () => {
    s.runs[1].lines = [line(20541, { payableDays: 28 })];
    expect((await get()).months[1]).toMatchObject({ revisedGross: 25207, netArrear: 4666 });
  });
  it('tells which month is still open', async () => {
    s.runs.push({ id: 11, year: 2026, month: 11, status: 'CALCULATED', lines: [line(22008)] });
    expect((await get()).months.map((m: { runStatus: string }) => m.runStatus)).toEqual(['LOCKED', 'APPROVED', 'CALCULATED']);
  });
  it('no payroll run yet → no arrear', async () => {
    s.runs = [];
    expect(await get()).toMatchObject({ months: [], netArrearTotal: 0 });
  });
  it('needs the view permission, and the revision must be this company’s', async () => {
    expect((await estimate(req(undefined, 'GET'), p(2))).status).toBe(404);
    s.perm = false;
    expect((await estimate(req(undefined, 'GET'), p(1))).status).toBe(403);
  });
});

describe('approving', () => {
  it('saves the arrear exactly as estimated, without the run status', async () => {
    expect((await approve(req({ plannedArrear: JAN }), p(1))).status).toBe(200);
    expect(s.requestUpdates[0]).toMatchObject({ status: 'APPROVED', plannedArrearYear: 2027, plannedArrearMonth: 1 });
    const months = (s.arrearWrites[0].months as { create: Record<string, unknown>[] }).create;
    expect(s.arrearWrites[0]).toMatchObject({ netArrearTotal: 10000, arrearFromMonth: 9, arrearToMonth: 10, oldGross: 22008, revisedGross: 27008 });
    expect(months[0]).not.toHaveProperty('runStatus');
  });
  it('without a body works as before and leaves the plan alone', async () => {
    expect((await approve(req(), p(1))).status).toBe(200);
    expect(s.requestUpdates[0]).not.toHaveProperty('plannedArrearYear');
  });
  it('keeps the month chosen by an earlier approver', async () => {
    s.step = { kind: 'advance', stage: 2, status: 'pending_hr', label: 'Approver 2' };
    expect((await approve(req({ plannedArrear: JAN }), p(1))).status).toBe(200);
    expect(s.requestUpdates[0]).toMatchObject({ status: 'PENDING_HR', plannedArrearYear: 2027 });
    expect((await (await estimate(req(undefined, 'GET'), p(1))).json()).plannedArrear).toEqual(JAN);
  });
  it('refuses a closed payroll month and one before the effective month', async () => {
    expect((await approve(req({ plannedArrear: { year: 2026, month: 10 } }), p(1))).status).toBe(400);
    expect((await approve(req({ plannedArrear: { year: 2026, month: 8 } }), p(1))).status).toBe(400);
    expect((await approve(req({ plannedArrear: { year: 2026, month: 13 } }), p(1))).status).toBe(400);
    expect(s.requestUpdates).toEqual([]);
  });
});

describe('changing the planned month', () => {
  it('sets and clears it', async () => {
    expect((await plan(req({ plannedArrear: JAN }, 'PATCH'), p(7))).status).toBe(200);
    expect(s.request).toMatchObject({ plannedArrearYear: 2027, plannedArrearMonth: 1 });
    expect((await plan(req({ plannedArrear: null }, 'PATCH'), p(7))).status).toBe(200);
    expect(s.request).toMatchObject({ plannedArrearYear: null, plannedArrearMonth: null });
  });
  it('not once applied, not without permission', async () => {
    s.arrear.status = 'APPLIED';
    expect((await plan(req({ plannedArrear: JAN }, 'PATCH'), p(7))).status).toBe(409);
    s.perm = false;
    expect((await plan(req({ plannedArrear: JAN }, 'PATCH'), p(7))).status).toBe(403);
  });
});

describe('applying', () => {
  it('only to the planned month', async () => {
    Object.assign(s.request, { plannedArrearYear: 2027, plannedArrearMonth: 1 });
    const res = await apply(req({ payrollRunId: 12 }), p(7));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/planned for Jan 2027/);
    expect(s.lineUpdates).toBe(0);
    expect((await apply(req({ payrollRunId: 13 }), p(7))).status).toBe(200);
    expect(s.lineUpdates).toBe(1);
  });
  it('to any open month when nothing is planned', async () => {
    expect((await apply(req({ payrollRunId: 12 }), p(7))).status).toBe(200);
  });
  it('never your own arrear', async () => {
    const res = await apply(req({ payrollRunId: 13 }, 'POST', 50), p(7));
    expect(res.status).toBe(403);
    expect(s.lineUpdates).toBe(0);
  });
});

describe('reminder on Salary Processing', () => {
  it('counts arrears planned for this month or earlier that are not applied', async () => {
    const res = await planned(req(undefined, 'GET', 10, 'http://x/a?year=2027&month=1'));
    expect(await res.json()).toEqual({ count: 2, total: 10000 });
    expect(s.plannedWhere).toMatchObject({ companyId: 1, status: 'CALCULATED' });
    expect((await planned(req(undefined, 'GET', 10, 'http://x/a?year=2027&month=0'))).status).toBe(400);
  });
});
