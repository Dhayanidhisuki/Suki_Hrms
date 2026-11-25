/**
 * Who may see and change what on Masters → Cost Centres & Projects. The real
 * route handlers run; only the database is a stand-in.
 */
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { levelFor, type PageAccess } from '@/lib/pageAccess/catalog';
import { mayWrite } from '@/lib/pageAccess/writes';

const state = vi.hoisted(() => ({ codes: new Set<string>(), jobInfos: [] as unknown[] }));
const db = vi.hoisted(() => ({
  costCentre: { findMany: vi.fn(async () => []), findFirst: vi.fn(async () => ({ id: 1 })) },
  project: { findMany: vi.fn(async () => []) },
  department: { findMany: vi.fn(async () => []) },
  employee: { findMany: vi.fn(async (): Promise<unknown[]> => []) },
  payrollRun: { findMany: vi.fn(async () => []) },
  payrollLine: { findMany: vi.fn(async () => []) },
  $transaction: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({ prisma: db }));
vi.mock('@/lib/rbac', () => ({
  hasPermission: async (_role: number, p: { module: string; submodule?: string; action: string }) =>
    state.codes.has([p.module, p.submodule, p.action].filter(Boolean).join('.')),
}));
vi.mock('@/lib/companyScope', () => ({ getCompanyId: () => ({ companyId: 1 }) }));
vi.mock('@/lib/employee/scope', () => ({ scopeContextFromHeaders: () => ({ userId: 5, isSuperAdmin: false }), visibleEmployeeWhere: async () => ({}) }));
vi.mock('@/lib/birthdays', () => ({ istTodayIso: () => '2026-11-25' }));
vi.mock('@/lib/employee/resolveJob', () => ({ changeJob: vi.fn(), JobChangeError: class extends Error {} }));
vi.mock('@/lib/platform/audit/service', () => ({ audit: vi.fn() }));

const headers = { 'x-role-id': '9', 'x-company-id': '1' };
const get = async () => {
  const { GET } = await import('@/app/api/masters/cost-structure/route');
  const res = await GET(new NextRequest('http://localhost/api/masters/cost-structure', { headers }));
  return { status: res.status, body: await res.json() };
};
const assign = async (body: unknown) => {
  const { POST } = await import('@/app/api/masters/cost-structure/assign/route');
  return POST(new NextRequest('http://localhost/api/masters/cost-structure/assign', { method: 'POST', headers, body: JSON.stringify(body) }));
};

beforeEach(() => {
  vi.clearAllMocks();
  state.codes = new Set();
});

describe('overview', () => {
  it('is refused without masters.org.view', async () => {
    expect((await get()).status).toBe(403);
  });

  it('view-only role: page opens, nothing is editable, salary is never read', async () => {
    state.codes = new Set(['masters.org.view']);
    const { status, body } = await get();
    expect(status).toBe(200);
    expect(body.can).toEqual({ editMaster: false, assignCostCentre: false, seeCost: false });
    expect(body.cost).toBeNull();
    expect(db.payrollRun.findMany).not.toHaveBeenCalled();
    expect(db.payrollLine.findMany).not.toHaveBeenCalled();
  });

  it('shows salary only with payroll permission', async () => {
    state.codes = new Set(['masters.org.view', 'payroll.processing.view']);
    const { body } = await get();
    expect(body.can.seeCost).toBe(true);
    expect(body.cost).toEqual({ runs: [], run: null, lines: [] });
  });

  it('shows the cost centre in force today, not a future-dated move', async () => {
    state.codes = new Set(['masters.org.view']);
    const row = (from: string, costCentreId: number) => ({ effectiveFrom: new Date(`${from}T00:00:00Z`), costCentreId, department: { name: `D${costCentreId}` } });
    const person = { employeeCode: 'E1', oldEmployeeCode: null, firstName: 'A', lastName: 'B', projectAssignments: [] };
    db.employee.findMany.mockResolvedValueOnce([
      { ...person, id: 1, jobInfos: [row('2026-12-01', 2), row('2026-11-25', 1)] },
      { ...person, id: 2, jobInfos: [row('2026-12-15', 3)] }, // joins later
      { ...person, id: 3, jobInfos: [] },
    ]);
    const { body } = await get();
    expect(body.employees.map((e: { costCentreId: number | null }) => e.costCentreId)).toEqual([1, 3, null]);
    expect(body.employees[0].department).toBe('D1');
  });
});

describe('assign', () => {
  const cc = { employeeIds: [1], effectiveFrom: '2026-11-25', costCentreId: 1 };

  it('is refused for a view-only role', async () => {
    state.codes = new Set(['masters.org.view']);
    expect((await assign(cc)).status).toBe(403);
  });

  it('cost centre needs employee.edit', async () => {
    state.codes = new Set(['masters.org.view', 'masters.org.edit']);
    expect((await assign(cc)).status).toBe(403);
    expect(db.$transaction).not.toHaveBeenCalled();
    state.codes = new Set(['employee.edit']);
    expect((await assign(cc)).status).toBe(200);
  });

  it('projects need masters.org.edit', async () => {
    const project = { employeeIds: [1], effectiveFrom: '2026-11-25', projects: [{ projectId: 1, contributionPercent: 50 }] };
    state.codes = new Set(['employee.edit', 'masters.org.view']);
    expect((await assign(project)).status).toBe(403);
    expect((await assign({ ...project, costCentreId: 1 })).status).toBe(403);
    state.codes = new Set(['masters.org.edit']);
    expect((await assign(project)).status).toBe(200);
  });

  it('an inactive employee is refused, unless nothing would change', async () => {
    state.codes = new Set(['employee.edit']);
    const inactive = (costCentreId: number) => [{ id: 1, isActive: false, jobInfos: [{ costCentreId }] }];
    db.employee.findMany.mockResolvedValueOnce(inactive(2));
    expect((await (await assign(cc)).json()).results[0].ok).toBe(false);
    db.employee.findMany.mockResolvedValueOnce(inactive(1));
    expect((await (await assign(cc)).json()).results[0]).toEqual({ employeeId: 1, ok: true, message: 'Already in this cost centre' });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('never reaches an employee outside the login\'s data scope', async () => {
    state.codes = new Set(['masters.org.edit', 'employee.edit']);
    const body = await (await assign(cc)).json();
    expect(body.results).toEqual([{ employeeId: 1, ok: false, message: 'Employee not found or inactive' }]);
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

describe('per-page View / Edit (Admin > Roles)', () => {
  const PAGE = '/masters/cost-centres';
  const writes = [
    '/api/masters/cost-centres',
    '/api/masters/cost-centres/5',
    '/api/masters/projects',
    '/api/masters/projects/5',
  ];

  it.each(writes)('%s needs Edit on the combined page', (path) => {
    for (const level of ['NONE', 'VIEW'] as const) expect(mayWrite(path, { [PAGE]: level } as PageAccess)).toBe(false);
    expect(mayWrite(path, { [PAGE]: 'EDIT' } as PageAccess)).toBe(true);
  });

  it('assign needs Edit on this page or on Employees, whose Bulk Upload also sets a cost centre', () => {
    const path = '/api/masters/cost-structure/assign';
    expect(mayWrite(path, { [PAGE]: 'VIEW' } as PageAccess)).toBe(false);
    expect(mayWrite(path, { [PAGE]: 'EDIT' } as PageAccess)).toBe(true);
    expect(mayWrite(path, { '/employees': 'EDIT' } as PageAccess)).toBe(true);
  });

  it('the Cost Centre Report is a page that can be set', () => {
    expect(levelFor('/reports/finance/cost-centre', { '/reports/finance/cost-centre': 'VIEW' })).toBe('VIEW');
  });
});
