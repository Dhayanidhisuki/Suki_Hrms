/**
 * Finance > Project Costing + Salary JV (COPY-TABLE) + Budget Comparison.
 * Runs in the TESTCO tenant: a fabricated payroll run + line, two projects,
 * a 60/40 Production/FAI allocation, GL mapping and a department budget —
 * then asserts the report math end-to-end.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma } from '@/lib/prisma';
import { testTenant, req, baseMasters, createEmployee, type TestAuth } from './employee-helpers';

let companyId: number;
let auth: TestAuth;
let employeeId = 0;
let projectA = 0;
let projectB = 0;
let runId = 0;
let lineId = 0;
let glComponentId = 0;
let glComponentCreated = false;
let departmentId = 0;
const grantedPermIds: number[] = [];

const RUN_YEAR = 2027;
const RUN_MONTH = 1;

beforeAll(async () => {
  const t = await testTenant();
  companyId = t.companyId;
  auth = t.adminAuth;

  // TESTCO's company-admin predates these codes in some fixtures — grant and
  // unwind in afterAll (same convention as payroll-outputs.test.ts).
  const need = [
    'payroll.processing.view', 'payroll.processing.edit',
    'masters.org.view', 'masters.org.edit',
    'masters.statutory.view', 'masters.statutory.edit',
  ];
  const perms = await prisma.permission.findMany({ where: { code: { in: need } }, select: { id: true, code: true } });
  for (const p of perms) {
    const existing = await prisma.rolePermission.findUnique({
      where: { roleId_permissionId: { roleId: auth.roleId, permissionId: p.id } },
    });
    if (!existing) {
      const created = await prisma.rolePermission.create({ data: { roleId: auth.roleId, permissionId: p.id } });
      grantedPermIds.push(created.id ?? 0);
    }
  }

  const { POST: postProject } = await import('@/app/api/masters/projects/route');
  const mkProject = async (code: string, name: string) => {
    // Idempotent — a previous failed run may have left the row behind.
    const existing = await prisma.project.findUnique({ where: { companyId_code: { companyId, code } } });
    if (existing) {
      await prisma.project.update({ where: { id: existing.id }, data: { deletedAt: null, isActive: true } });
      return existing.id;
    }
    const res = await postProject(req('http://localhost/api/masters/projects', { method: 'POST', auth, body: { code, name } }));
    expect(res.status).toBe(201);
    return ((await res.json()) as { id: number }).id;
  };
  projectA = await mkProject('PTEST-A', 'Project Alpha');
  projectB = await mkProject('PTEST-B', 'Project Beta');

  const emp = await createEmployee(auth, { firstName: 'Cost', lastName: 'Alloc' });
  employeeId = emp.id;

  const masters = await baseMasters();
  departmentId = masters.department.id;

  const run = await prisma.payrollRun.create({ data: { companyId, year: RUN_YEAR, month: RUN_MONTH, status: 'CALCULATED' } });
  runId = run.id;
  const line = await prisma.payrollLine.create({
    data: {
      payrollRunId: runId, employeeId, status: 'OK',
      grossEarnings: 40000, otherEarningsTotal: 0,
      pfEmployee: 1800, pfEmployer: 1800, epsEmployer: 0,
      esiEmployee: 225, esiEmployer: 975,
      professionalTax: 208, tds: 500, otherDeductionsTotal: 467, lwfAmount: 10,
      netSalary: 33000,
    },
  });
  lineId = line.id;

  // One earning component with a GL code → its own JV Dr line.
  let sc = await prisma.salaryComponent.findFirst({ where: { companyId, glCode: { not: null }, deletedAt: null } });
  if (!sc) {
    sc = await prisma.salaryComponent.create({
      data: { companyId, code: 'JV_EARN_T', name: 'JV Test Earning', type: 'earning', glCode: '500000000001', glName: 'TEST SALARY GL' },
    });
    glComponentCreated = true;
  }
  glComponentId = sc.id;
  await prisma.payrollLineComponent.create({ data: { payrollLineId: lineId, salaryComponentId: sc.id, amount: 30000 } });

  // Payable GL mapping used by the JV.
  const gls: [string, string, string][] = [
    ['SALARY_EXPENSE', '500000000099', 'SALARY EXPENSE'],
    ['EMPLOYER_PF', '500000000005', 'EMPLOYER PF EXP'],
    ['EMPLOYER_ESI', '500000000006', 'EMPLOYER ESI EXP'],
    ['PF_PAYABLE', '200000000015', 'PF PAYABLE'],
    ['ESI_PAYABLE', '200000000014', 'ESI PAYABLE'],
    ['PT_PAYABLE', '200000000017', 'PT PAYABLE'],
    ['TDS_PAYABLE', '200000000001', 'TDS PAYABLE'],
    ['OTHER_DEDUCTIONS', '200000000009', 'OTHER DED PAYABLE'],
    ['NET_SALARY', '200000000006', 'SALARIES PAYABLE'],
  ];
  for (const [key, glCode, glName] of gls) {
    await prisma.companyPayableGl.upsert({
      where: { companyId_key: { companyId, key } },
      create: { companyId, key, glCode, glName },
      update: { glCode, glName },
    });
  }
});

afterAll(async () => {
  await prisma.employeeProjectAllocation.deleteMany({ where: { employeeId } });
  await prisma.departmentBudget.deleteMany({ where: { companyId, year: RUN_YEAR, month: RUN_MONTH } });
  await prisma.companyPayableGl.deleteMany({ where: { companyId, glCode: { startsWith: '2000000' } } });
  await prisma.companyPayableGl.deleteMany({ where: { companyId, glCode: { startsWith: '5000000' } } });
  await prisma.payrollLineComponent.deleteMany({ where: { payrollLineId: lineId } });
  if (lineId) await prisma.payrollLine.delete({ where: { id: lineId } });
  if (runId) await prisma.payrollRun.delete({ where: { id: runId } });
  if (glComponentCreated && glComponentId) await prisma.salaryComponent.delete({ where: { id: glComponentId } });
  for (const id of [projectA, projectB]) {
    if (id) await prisma.project.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } });
  }
  for (const id of grantedPermIds) {
    await prisma.rolePermission.delete({ where: { id } }).catch(() => {});
  }
  if (employeeId) {
    const { purgeEmployee } = await import('./employee-helpers');
    await purgeEmployee(employeeId).catch(() => {});
  }
});

describe('EmployeeProjectAllocation API', () => {
  it('rejects a set that does not total 100%', async () => {
    const { PUT } = await import('@/app/api/payroll/project-allocations/route');
    const res = await PUT(req('http://localhost/api/payroll/project-allocations', {
      method: 'PUT', auth,
      body: { year: RUN_YEAR, month: RUN_MONTH, employeeId, allocations: [{ projectId: projectA, percentage: 60 }, { projectId: projectB, percentage: 30 }] },
    }));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toContain('100%');
  });

  it('saves a 60/40 Production/FAI split and reads it back', async () => {
    const { PUT, GET } = await import('@/app/api/payroll/project-allocations/route');
    const put = await PUT(req('http://localhost/api/payroll/project-allocations', {
      method: 'PUT', auth,
      body: {
        year: RUN_YEAR, month: RUN_MONTH, employeeId,
        allocations: [
          { projectId: projectA, percentage: 60, category: 'PRODUCTION' },
          { projectId: projectB, percentage: 40, category: 'FAI' },
        ],
      },
    }));
    expect(put.status).toBe(200);

    const res = await GET(req(`http://localhost/api/payroll/project-allocations?year=${RUN_YEAR}&month=${RUN_MONTH}&search=Alloc`, { auth }));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { data: { employeeId: number; totalPct: number; allocations: unknown[] }[] };
    const row = json.data.find((r) => r.employeeId === employeeId);
    expect(row?.totalPct).toBe(100);
    expect(row?.allocations).toHaveLength(2);
  });

  it('copy-forward duplicates the month for employees without rows', async () => {
    const { POST } = await import('@/app/api/payroll/project-allocations/route');
    const res = await POST(req('http://localhost/api/payroll/project-allocations', {
      method: 'POST', auth, body: { action: 'copy', year: RUN_YEAR, month: RUN_MONTH + 1 },
    }));
    expect(res.status).toBe(200);
    const copied = await prisma.employeeProjectAllocation.count({ where: { employeeId, year: RUN_YEAR, month: RUN_MONTH + 1 } });
    expect(copied).toBe(2);
  });
});

describe('Project Cost report', () => {
  it('splits gross by allocation % per project (cost view)', async () => {
    const { GET } = await import('@/app/api/reports/finance/project-cost/route');
    const res = await GET(req(`http://localhost/api/reports/finance/project-cost?runId=${runId}&view=cost`, { auth }));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { rows: { project: string; prodCost: number; faiCost: number; totalCost: number }[] };
    const a = json.rows.find((r) => r.project === 'Project Alpha');
    const b = json.rows.find((r) => r.project === 'Project Beta');
    expect(a?.prodCost).toBeCloseTo(24000, 0);
    expect(b?.faiCost).toBeCloseTo(16000, 0);
  });

  it('reports fractional headcount per project (headcount view)', async () => {
    const { GET } = await import('@/app/api/reports/finance/project-cost/route');
    const res = await GET(req(`http://localhost/api/reports/finance/project-cost?runId=${runId}&view=headcount`, { auth }));
    const json = (await res.json()) as { rows: { project: string; prodHeadcount: number; faiHeadcount: number }[] };
    expect(json.rows.find((r) => r.project === 'Project Alpha')?.prodHeadcount).toBeCloseTo(0.6, 2);
    expect(json.rows.find((r) => r.project === 'Project Beta')?.faiHeadcount).toBeCloseTo(0.4, 2);
  });
});

describe('Salary JV (COPY-TABLE)', () => {
  it('posts Dr per component GL and balances Dr = Cr', async () => {
    const { GET } = await import('@/app/api/reports/finance/salary-jv/route');
    const res = await GET(req(`http://localhost/api/reports/finance/salary-jv?runId=${runId}`, { auth }));
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      rows: { glCode: string; dr: number; cr: number }[];
      totals: { dr: number; cr: number };
    };
    const dr = (code: string) => json.rows.filter((r) => r.glCode === code).reduce((s, r) => s + r.dr, 0);
    const cr = (code: string) => json.rows.filter((r) => r.glCode === code).reduce((s, r) => s + r.cr, 0);

    // Component row carries the amount inside its own GL; the 10,000 gross
    // residual lands in OTHER EARNINGS on the default expense GL.
    expect(dr('500000000001')).toBeCloseTo(30000, 0);
    expect(dr('500000000099')).toBeCloseTo(10000, 0);
    expect(dr('500000000005')).toBeCloseTo(1800, 0); // employer PF
    expect(dr('500000000006')).toBeCloseTo(975, 0);  // employer ESI
    expect(cr('200000000015')).toBeCloseTo(3600, 0); // PF ee + er
    expect(cr('200000000014')).toBeCloseTo(1200, 0); // ESI ee + er
    expect(cr('200000000017')).toBeCloseTo(208, 0);  // PT
    expect(cr('200000000001')).toBeCloseTo(500, 0);  // TDS
    expect(cr('200000000009')).toBeCloseTo(467, 0);  // other deductions
    expect(cr('200000000006')).toBeCloseTo(33000, 0); // net salary accrual
    expect(json.totals.dr).toBeCloseTo(json.totals.cr, 2);
  });
});

describe('Budget Comparison', () => {
  it('compares department budget vs actual run cost with variance', async () => {
    const { PUT } = await import('@/app/api/masters/department-budgets/route');
    const put = await PUT(req('http://localhost/api/masters/department-budgets', {
      method: 'PUT', auth,
      body: { year: RUN_YEAR, month: RUN_MONTH, rows: [{ departmentId, amount: 50000 }] },
    }));
    expect(put.status).toBe(200);

    const { GET } = await import('@/app/api/reports/finance/budget-comparison/route');
    const res = await GET(req(`http://localhost/api/reports/finance/budget-comparison?runId=${runId}`, { auth }));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { rows: { department: string; budget: number | null; actual: number; variance: number | null }[] };
    // Actual = gross + employer PF + employer ESI + LWF = 40000+1800+975+10.
    const row = json.rows.find((r) => r.budget === 50000);
    expect(row).toBeTruthy();
    expect(row!.actual).toBeCloseTo(42785, 0);
    expect(row!.variance).toBeCloseTo(-7215, 0);
  });
});
