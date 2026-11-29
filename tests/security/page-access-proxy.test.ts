/**
 * Per-page View / Edit (Admin > Roles) as the proxy enforces it. Runs the real
 * proxy() and the real page rules; only the database lookups are stand-ins.
 */
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MANAGED_PATHS, type PageAccess } from '@/lib/pageAccess/catalog';

const state = vi.hoisted(() => ({
  access: null as Record<string, string> | null,
  modules: ['masters', 'employee'] as string[],
  roleCode: 'hr-team-lead',
  isSuperAdmin: false,
  fail: false,
}));

vi.mock('@/lib/prisma', () => ({ prisma: { employee: { count: async () => 1 } } }));
vi.mock('@/lib/jwt', async (orig) => ({
  ...(await orig<typeof import('@/lib/jwt')>()),
  verifyTokenJose: async () => ({ userId: 5, roleId: 9, roleCode: state.roleCode, companyId: 1, isSuperAdmin: state.isSuperAdmin }),
}));
vi.mock('@/lib/session', async (orig) => ({ ...(await orig<typeof import('@/lib/session')>()), checkSession: async () => ({ ok: true }) }));
vi.mock('@/lib/moduleCatalog', () => ({ disabledModuleKeys: async () => new Set(), moduleKeyForPath: () => null }));
vi.mock('@/lib/rbac', () => ({ permissionModulesForRole: async () => state.modules, hasPermission: async () => true }));
vi.mock('@/lib/recruitment/access', () => ({ roleCanEditRecruitment: async () => true }));
vi.mock('@/lib/approvalFlowAccess', () => ({ flowsForPath: () => [], hiddenPathsFor: async () => [] }));
vi.mock('@/lib/pageAccess/server', () => ({
  pageAccessForRole: async () => {
    if (state.fail) throw new Error('database down');
    return state.access;
  },
}));

import { proxy } from '@/proxy';
import { SESSION_COOKIE } from '@/lib/session';

const BASE = 'http://localhost:3000';
async function send(path: string, method = 'GET') {
  const req = new NextRequest(`${BASE}${path}`, { method, headers: { cookie: `${SESSION_COOKIE}=t`, origin: BASE, host: 'localhost:3000' } });
  const res = (await proxy(req))!;
  const to = res.headers.get('location');
  return { status: res.status, to: to ? new URL(to).pathname : null, passed: res.headers.get('x-middleware-next') === '1' };
}
const only = (open: PageAccess): PageAccess => ({ ...Object.fromEntries([...MANAGED_PATHS].map((p) => [p, 'NONE' as const])), ...open });

beforeEach(() => {
  Object.assign(state, { access: null, modules: ['masters', 'employee', 'payroll', 'workforce', 'admin'], roleCode: 'hr-team-lead', isSuperAdmin: false, fail: false });
});

describe('a role with a page list', () => {
  beforeEach(() => {
    state.access = only({ '/recruitment/interviews': 'EDIT', '/masters/departments': 'VIEW', '/recruitment/setup': 'EDIT' });
  });

  it('opens the ticked pages', async () => {
    expect((await send('/recruitment/interviews')).passed).toBe(true);
    expect((await send('/masters/departments')).passed).toBe(true);
  });
  it('refuses a closed page even by direct link', async () => {
    for (const p of ['/payroll/processing', '/employees/12', '/admin/roles', '/masters/shift-masters', '/masters/email-templates', '/payroll/fnf']) expect((await send(p)).to).toBe('/access-denied');
  });
  it('lands on My Dashboard when the HR dashboards are closed', async () => {
    expect((await send('/')).to).toBe('/ess/dashboard');
    expect((await send('/dashboard/hr')).to).toBe('/ess/dashboard');
  });
  it('refuses every write on a View page but lets it be read', async () => {
    for (const m of ['POST']) expect((await send('/api/masters/departments', m)).status).toBe(403);
    for (const m of ['PUT', 'PATCH', 'DELETE']) expect((await send('/api/masters/departments/3', m)).status).toBe(403);
    expect((await send('/api/masters/departments')).passed).toBe(true);
  });
  it('allows writes on an Edit page', async () => {
    expect((await send('/api/masters/interview-panels', 'POST')).passed).toBe(true);
    expect((await send('/api/masters/interview-panels/4', 'PUT')).passed).toBe(true);
    expect((await send('/api/recruitment/interview-schedules', 'POST')).passed).toBe(true);
  });
  it('refuses writes that belong to closed modules', async () => {
    for (const [p, m] of [['/api/admin/roles/7/permissions', 'PUT'], ['/api/admin/roles/9/page-access', 'PUT'], ['/api/admin/users', 'POST'], ['/api/employees', 'POST']]) {
      expect((await send(p, m)).status, p).toBe(403);
    }
  });
  it('is not fooled by case, trailing slashes or encoding', async () => {
    for (const p of ['/masters/shift-masters/', '/payroll/processing/', '/masters/%73hift-masters']) expect((await send(p)).passed, p).toBe(false);
    expect((await send('/api/masters/departments/', 'POST')).passed).toBe(false);
    expect((await send('/api/masters/%64epartments', 'POST')).passed).toBe(false);
  });
  it('keeps the person’s own screens and sign-out', async () => {
    for (const p of ['/ess/dashboard', '/ess/my-interviews', '/profile', '/notifications', '/performance/my-goals', '/reports/attendance/overtime']) expect((await send(p)).passed, p).toBe(true);
    expect((await send('/api/auth/logout', 'POST')).status).not.toBe(403);
  });
});

describe('everyone else', () => {
  it('a role with no list is unaffected', async () => {
    expect((await send('/payroll/processing')).passed).toBe(true);
    expect((await send('/api/masters/departments', 'POST')).passed).toBe(true);
  });
  it('Company Admin and the superadmin are never limited', async () => {
    state.access = only({});
    state.roleCode = 'company-admin';
    expect((await send('/payroll/processing')).passed).toBe(true);
    expect((await send('/api/masters/departments', 'POST')).passed).toBe(true);
    Object.assign(state, { roleCode: 'x', isSuperAdmin: true });
    expect((await send('/superadmin/companies')).passed).toBe(true);
  });
  it('a list never opens what the permissions refuse', async () => {
    state.modules = ['masters'];
    state.access = only({ '/payroll/processing': 'EDIT' });
    expect((await send('/payroll/processing')).to).toBe('/access-denied');
  });
  it('a failed lookup never opens a page', async () => {
    state.fail = true;
    await expect(send('/payroll/processing')).rejects.toThrow('database down');
  });
});

describe('employee profile tabs (Admin > Roles, under Employee Master)', () => {
  const tab = (k: string) => `/employees/:id/tab/${k}`;
  beforeEach(() => {
    state.access = only({ '/employees': 'EDIT', [tab('salary')]: 'NONE', [tab('kyc')]: 'VIEW' });
  });

  it('the profile page itself still opens', async () => {
    expect((await send('/employees/12')).passed).toBe(true);
  });
  it('a Hidden tab’s data is refused, read or write', async () => {
    for (const [p, m] of [['/api/employees/12/salary', 'GET'], ['/api/employees/12/ctc', 'GET'], ['/api/employees/12/salary/breakup', 'GET'], ['/api/employees/12/salary', 'POST'], ['/api/employees/12/salary/3', 'DELETE']]) {
      expect((await send(p, m)).status, `${m} ${p}`).toBe(403);
    }
  });
  it('a Read only tab can be read but not changed', async () => {
    expect((await send('/api/employees/12/kyc')).passed).toBe(true);
    expect((await send('/api/employees/12/kyc', 'PUT')).status).toBe(403);
    expect((await send('/api/employees/12/kyc/reveal', 'POST')).passed).toBe(true);
  });
  it('Edit tabs and the header work as before', async () => {
    expect((await send('/api/employees/12/basic', 'PUT')).passed).toBe(true);
    expect((await send('/api/employees/12/dependents', 'POST')).passed).toBe(true);
    expect((await send('/api/employees/12')).passed).toBe(true);
  });
  it('a role with no list is not limited by tabs', async () => {
    state.access = null;
    expect((await send('/api/employees/12/salary')).passed).toBe(true);
    expect((await send('/api/employees/12/salary', 'POST')).passed).toBe(true);
  });
  it('Company Admin is never limited by tabs', async () => {
    state.roleCode = 'company-admin';
    expect((await send('/api/employees/12/salary')).passed).toBe(true);
  });
});
