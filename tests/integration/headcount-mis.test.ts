/**
 * Headcount MIS grid (KUN "MIS Report — Employee HeadCount Report"):
 * salary-structure × department rows with Op.Bal / Joined / Left / Cl.Bal
 * for every month of a financial year.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma } from '@/lib/prisma';
import { testTenant, req, createEmployee, purgeEmployee, type TestAuth } from './employee-helpers';

let adminAuth: TestAuth;
let deptId = 0;
let deptName = '';
const employeeIds: number[] = [];
const exitIds: number[] = [];

beforeAll(async () => {
  const t = await testTenant();
  adminAuth = t.adminAuth;

  // A dedicated department isolates this file's rows from other fixtures.
  const tag = Date.now().toString(36);
  const dept = await prisma.department.create({
    data: { name: `MIS-Test-${tag}`, code: `MIST${tag}`.slice(0, 20) },
    select: { id: true, name: true },
  });
  deptId = dept.id;
  deptName = dept.name;

  // Emp A — joined before the FY → sits in April opening balance; leaves in Aug.
  const a = await createEmployee(adminAuth, { firstName: 'Mis', lastName: 'Opbal', departmentId: deptId, joinDate: '2025-03-15' });
  // Emp B — joins in June; PF-restricted so it lands in the PF RESTRICT group.
  const b = await createEmployee(adminAuth, { firstName: 'Mis', lastName: 'Joiner', departmentId: deptId, joinDate: '2025-06-15' });
  employeeIds.push(a.id, b.id);

  await prisma.jobInfo.updateMany({
    where: { employeeId: b.id, effectiveTo: null },
    data: { pfRestrictionAmount: 15000 },
  });

  const exit = await prisma.exitInterview.create({
    data: { employeeId: a.id, exitDate: new Date('2025-08-20'), exitType: 'resignation' },
  });
  exitIds.push(exit.id);
});

afterAll(async () => {
  if (exitIds.length) await prisma.exitInterview.deleteMany({ where: { id: { in: exitIds } } });
  for (const id of employeeIds) await purgeEmployee(id);
  if (deptId) await prisma.department.delete({ where: { id: deptId } });
});

describe('GET /api/reports/headcount?fy=', () => {
  it('returns the FY grid: Apr–Mar months, structure groups, dept rows, totals', async () => {
    const { GET } = await import('@/app/api/reports/headcount/route');
    const res = await GET(req('http://localhost/api/reports/headcount?fy=2025', { auth: adminAuth }));
    expect(res.status).toBe(200);
    const j = await res.json();

    expect(j.mode).toBe('mis');
    expect(j.fy).toBe('2025-26');
    expect(j.months).toHaveLength(12);
    expect(j.months[0]).toBe('Apr');
    expect(j.months[11]).toBe('Mar');
    expect(j.groups.length).toBeGreaterThanOrEqual(1);

    // Cell invariant: Cl.Bal = Op.Bal + Joined − Left, everywhere.
    for (const g of j.groups) {
      for (const r of g.rows) {
        for (const c of r.cells) expect(c.cl).toBe(c.op + c.joined - c.left);
      }
      for (const c of g.total) expect(c.cl).toBe(c.op + c.joined - c.left);
      // A group's April Op.Bal must equal the sum of its department rows.
      const aprOp = g.rows.reduce((s: number, r: { cells: { op: number }[] }) => s + r.cells[0].op, 0);
      expect(g.total[0].op).toBe(aprOp);
    }
    for (const c of j.grandTotal) expect(c.cl).toBe(c.op + c.joined - c.left);
  });

  it('attributes join/exit movement to the right months and structure group', async () => {
    const { GET } = await import('@/app/api/reports/headcount/route');
    const res = await GET(req('http://localhost/api/reports/headcount?fy=2025', { auth: adminAuth }));
    const j = await res.json();

    // Emp A (no PF restriction) → "Sal Structure" group, MIS-Test dept.
    const plain = j.groups.find((g: { structure: string }) => g.structure === 'Sal Structure');
    const rowA = plain?.rows.find((r: { department: string }) => r.department === deptName);
    expect(rowA).toBeTruthy();
    // Apr (idx 0): opened the year already employed.
    expect(rowA.cells[0].op).toBe(1);
    // Jun (idx 2): emp B joined — but B is PF-restricted, so not in this group.
    expect(rowA.cells[2].joined).toBe(0);
    // Aug (idx 4): emp A exited.
    expect(rowA.cells[4].left).toBe(1);

    // Emp B → PF RESTRICT group, joined Jun.
    const restricted = j.groups.find((g: { structure: string }) => g.structure === 'PF RESTRICT SAL STRUCTURE');
    const rowB = restricted?.rows.find((r: { department: string }) => r.department === deptName);
    expect(rowB).toBeTruthy();
    expect(rowB.cells[2].joined).toBe(1);
    expect(rowB.cells[0].op).toBe(0);
  });

  it('streams the KUN grid as CSV and 400s on a bad fy', async () => {
    const { GET } = await import('@/app/api/reports/headcount/route');
    const csv = await GET(req('http://localhost/api/reports/headcount?fy=2025&format=csv', { auth: adminAuth }));
    expect(csv.status).toBe(200);
    const text = await csv.text();
    expect(text).toContain('MIS Report (Employee HeadCount Report)');
    expect(text).toContain('Grand Total');
    expect(text).toContain('Item(s)');

    const bad = await GET(req('http://localhost/api/reports/headcount?fy=abc', { auth: adminAuth }));
    expect(bad.status).toBe(400);
  });
});
