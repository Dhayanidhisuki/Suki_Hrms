/**
 * Salary Register (KUN "Salary Register" workbook format, checklist item 1):
 * builds a small payroll run in the TESTCO tenant with named earning and
 * deduction components, then verifies the register math end-to-end —
 * fixed vs earned columns, the deduction remainder, and the three invariants
 * the workbook's own columns must always satisfy:
 *   Total Earning − Total Deduction = Net Amount
 *   named deductions + Other Deduction = Total Deduction
 *   ACTUAL GROSS = fixedGross + additionalGross
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma } from '@/lib/prisma';
import { testTenant, req, baseMasters, createEmployee, purgeEmployee, type TestAuth } from './employee-helpers';

let companyId: number;
let auth: TestAuth;
const created: number[] = [];
const grantedPermIds: number[] = [];

let runId = 0;
let revisionId = 0;
let basicComponentId = 0;
let hraComponentId = 0;
let canteenComponentId = 0;
let miscDedComponentId = 0;
let componentsCreated = false;

const RUN_YEAR = 2027;
const RUN_MONTH = 3;

beforeAll(async () => {
  const t = await testTenant();
  companyId = t.companyId;
  auth = t.adminAuth;

  const need = ['payroll.processing.view', 'payroll.processing.edit'];
  const perms = await prisma.permission.findMany({ where: { code: { in: need } }, select: { id: true } });
  for (const p of perms) {
    const existing = await prisma.rolePermission.findUnique({ where: { roleId_permissionId: { roleId: auth.roleId, permissionId: p.id } } });
    if (!existing) grantedPermIds.push((await prisma.rolePermission.create({ data: { roleId: auth.roleId, permissionId: p.id } })).id);
  }

  // Leftovers from an aborted run — clean so the fixture is idempotent.
  const leftoverRuns = await prisma.payrollRun.findMany({ where: { companyId, year: RUN_YEAR, month: RUN_MONTH } });
  for (const r of leftoverRuns) {
    await prisma.payrollLineComponent.deleteMany({ where: { payrollLine: { payrollRunId: r.id } } });
    await prisma.payrollLine.deleteMany({ where: { payrollRunId: r.id } });
    await prisma.payrollRun.delete({ where: { id: r.id } });
  }
  for (const code of ['BASIC', 'HRA', 'CANTEEN_DED', 'MISC_DED_TEST']) {
    const c = await prisma.salaryComponent.findFirst({ where: { companyId, code } });
    if (c) {
      await prisma.employeeSalaryComponent.deleteMany({ where: { salaryComponentId: c.id } });
      await prisma.salaryComponent.delete({ where: { id: c.id } });
    }
  }
});

afterAll(async () => {
  if (runId) {
    await prisma.payrollLineComponent.deleteMany({ where: { payrollLine: { payrollRunId: runId } } });
    await prisma.payrollLine.deleteMany({ where: { payrollRunId: runId } });
    await prisma.payrollRun.delete({ where: { id: runId } });
  }
  if (revisionId) {
    await prisma.employeeSalaryComponent.deleteMany({ where: { salaryRevisionId: revisionId } });
    await prisma.employeeSalaryRevision.delete({ where: { id: revisionId } });
  }
  for (const id of created.reverse()) await purgeEmployee(id);
  if (componentsCreated) {
    await prisma.salaryComponent.deleteMany({ where: { id: { in: [basicComponentId, hraComponentId, canteenComponentId, miscDedComponentId] } } });
  }
  if (grantedPermIds.length) await prisma.rolePermission.deleteMany({ where: { id: { in: grantedPermIds } } });
});

describe('Salary Register', () => {
  it('builds the fixture: a run with named components', async () => {
    const masters = await baseMasters();

    // Company-scoped components with the register's synonym codes.
    const mkComponent = async (code: string, name: string, type: string) => {
      const existing = await prisma.salaryComponent.findFirst({ where: { companyId, code, deletedAt: null } });
      if (existing) return existing.id;
      return (await prisma.salaryComponent.create({ data: { companyId, code, name, type } })).id;
    };
    basicComponentId = await mkComponent('BASIC', 'Basic Salary', 'earning');
    hraComponentId = await mkComponent('HRA', 'HRA', 'earning');
    canteenComponentId = await mkComponent('CANTEEN_DED', 'Canteen Deduction', 'deduction');
    miscDedComponentId = await mkComponent('MISC_DED_TEST', 'Unmapped Deduction', 'deduction');
    componentsCreated = true;

    const emp = await createEmployee(auth, { companyId });
    created.push(emp.id);

    const run = await prisma.payrollRun.create({ data: { companyId, year: RUN_YEAR, month: RUN_MONTH, status: 'CALCULATED' } });
    runId = run.id;

    // A salary revision so the fixed-structure columns have data.
    const revision = await prisma.employeeSalaryRevision.create({
      data: {
        employeeId: emp.id,
        financialYear: '2027-28',
        grossSalary: 30000,
        effectiveFrom: new Date(Date.UTC(RUN_YEAR, 0, 1)),
        components: {
          create: [
            { salaryComponentId: basicComponentId, amount: 20000 },
            { salaryComponentId: hraComponentId, amount: 10000 },
          ],
        },
      },
    });
    revisionId = revision.id;

    const line = await prisma.payrollLine.create({
      data: {
        payrollRunId: run.id,
        employeeId: emp.id,
        totalWorkingDays: 31,
        payableDays: 31,
        lopDays: 0,
        fixedGross: 30000,
        additionalGross: 0,
        grossEarnings: 29500, // 20000 basic + 9500 HRA earned
        otherEarningsTotal: 0,
        pfEmployee: 1800,
        esiEmployee: 0,
        professionalTax: 200,
        tds: 500,
        lwfAmount: 0,
        healthInsurance: 0,
        otherDeductionsTotal: 600, // canteen 300 + unmapped 300
        netSalary: 26400, // 29500 − (pf 1800 + pt 200 + tds 500 + canteen 300 + misc 300)
        status: 'OK',
      },
    });
    await prisma.payrollLineComponent.createMany({
      data: [
        { payrollLineId: line.id, salaryComponentId: basicComponentId, amount: 20000 },
        { payrollLineId: line.id, salaryComponentId: hraComponentId, amount: 9500 },
        { payrollLineId: line.id, salaryComponentId: canteenComponentId, amount: 300 },
        { payrollLineId: line.id, salaryComponentId: miscDedComponentId, amount: 300 },
      ],
    });
  });

  it('returns the register with the workbook invariants holding', async () => {
    const { GET } = await import('@/app/api/reports/payroll/salary-register/route');
    const res = await GET(req(`http://localhost/api/reports/payroll/salary-register?year=${RUN_YEAR}&month=${RUN_MONTH}`, { auth }));
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(200);
    const body = await res.json();
    expect(body.run?.id).toBe(runId);
    expect(body.rows.length).toBeGreaterThan(0);

    const row = body.rows[0];
    // Fixed-structure columns from the revision.
    expect(row.fixedBasic).toBe(20000);
    expect(row.fixedHra).toBe(10000);
    // Earned columns from the run's components.
    expect(row.earnedBasic).toBe(20000);
    expect(row.earnedHra).toBe(9500);
    // Named deduction column from the component row.
    expect(row.canteenDed).toBe(300);
    // Statutory columns from the line fields.
    expect(row.pf).toBe(1800);
    expect(row.pt).toBe(200);
    expect(row.tds).toBe(500);
    // Total Earning = gross + other earnings.
    expect(row.totalEarning).toBe(29500);
    // Invariant 1: Total Earning − Total Deduction = Net.
    expect(row.totalEarning - row.totalDeduction).toBeCloseTo(row.netAmount, 2);
    // Invariant 2: named deductions + Other Deduction = Total Deduction.
    const named =
      row.canteenDed + row.lwf + row.mobileDed + row.otherDed + row.mediclaim +
      row.salaryAdv + row.snacksDed + row.pf + row.esi + row.pt + row.tds + row.otherDeduction;
    expect(named).toBeCloseTo(row.totalDeduction, 2);
    // The unmapped MISC_DED_TEST component folds into Other Deduction.
    expect(row.otherDeduction).toBeCloseTo(300, 2);
    // Invariant 3: ACTUAL GROSS = fixedGross + additionalGross.
    expect(row.actualGross).toBe(30000);
    // Days columns pass through.
    expect(row.salCalDays).toBe(31);
    expect(row.payDays).toBe(31);
  });

  it('exports the full-column CSV', async () => {
    const { GET } = await import('@/app/api/reports/payroll/salary-register/route');
    const res = await GET(req(`http://localhost/api/reports/payroll/salary-register?year=${RUN_YEAR}&month=${RUN_MONTH}&format=csv`, { auth }));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/csv');
    const csv = await res.text();
    const headerRow = csv.split('\n')[0];
    // The workbook's own header set, in order.
    expect(headerRow).toContain('Fixed Gross');
    expect(headerRow).toContain('ACTUAL GROSS');
    expect(headerRow).toContain('Sal Cal Days');
    expect(headerRow).toContain('Total Earning');
    expect(headerRow).toContain('Other Deduction');
    expect(headerRow).toContain('Net Amount');
    expect(headerRow.split(',')).toHaveLength(45);
  });

  it('returns run: null with 200 for a period with no run', async () => {
    const { GET } = await import('@/app/api/reports/payroll/salary-register/route');
    const res = await GET(req('http://localhost/api/reports/payroll/salary-register?year=2090&month=1', { auth }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.run).toBeNull();
    expect(body.rows).toHaveLength(0);
  });
});
