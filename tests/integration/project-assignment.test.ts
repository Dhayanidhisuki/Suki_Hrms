/**
 * ProjectAssignment: Masters → Projects → Assign and the employee profile's
 * Projects tab share one table and one rule set. Uses the generic admin
 * fixture (whatever company that admin belongs to) rather than the TESTCO
 * tenant, which is not seeded on every dev database.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma } from '@/lib/prisma';
import { createTestEmployee, deleteTestEmployee, getAdminAuth, makeRequest } from './fixtures';

let companyId: number;
let auth: Awaited<ReturnType<typeof getAdminAuth>>;
let employeeId = 0;
let projectA = 0;
let projectB = 0;
let firstAssignmentId = 0;
const grantedPermIds: number[] = [];

const req = (url: string, opts: { method?: string; body?: unknown } = {}) => makeRequest(url, { ...opts, auth, companyId });
const projCtx = (projectId: number) => ({ params: Promise.resolve({ id: String(projectId) }) });
const empCtx = (empId: number) => ({ params: Promise.resolve({ id: String(empId) }) });
const empRowCtx = (empId: number, recordId: number) => ({ params: Promise.resolve({ id: String(empId), recordId: String(recordId) }) });

beforeAll(async () => {
  auth = await getAdminAuth();
  const adminUser = await prisma.user.findUnique({ where: { id: auth.userId }, select: { companyId: true } });
  if (!adminUser?.companyId) throw new Error('Admin fixture user has no company');
  companyId = adminUser.companyId;

  const need = ['masters.org.view', 'masters.org.edit', 'employee.view', 'employee.edit'];
  const perms = await prisma.permission.findMany({ where: { code: { in: need } }, select: { id: true } });
  for (const p of perms) {
    const existing = await prisma.rolePermission.findUnique({ where: { roleId_permissionId: { roleId: auth.roleId, permissionId: p.id } } });
    if (!existing) {
      const created = await prisma.rolePermission.create({ data: { roleId: auth.roleId, permissionId: p.id } });
      grantedPermIds.push(created.id);
    }
  }

  const mkProject = async (code: string, name: string) => {
    const existing = await prisma.project.findUnique({ where: { companyId_code: { companyId, code } } });
    if (existing) {
      await prisma.projectAssignment.deleteMany({ where: { projectId: existing.id } });
      await prisma.project.update({ where: { id: existing.id }, data: { deletedAt: null, isActive: true } });
      return existing.id;
    }
    const created = await prisma.project.create({ data: { companyId, code, name } });
    return created.id;
  };
  projectA = await mkProject('PASG-A', 'Assignment Alpha');
  projectB = await mkProject('PASG-B', 'Assignment Beta');

  const emp = await createTestEmployee(auth, { firstName: 'Project', lastName: 'Assignee' });
  employeeId = emp.id;
});

afterAll(async () => {
  await prisma.projectAssignment.deleteMany({ where: { employeeId } }).catch(() => {});
  await deleteTestEmployee(employeeId);
  for (const id of [projectA, projectB]) {
    if (id) await prisma.project.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } }).catch(() => {});
  }
  for (const id of grantedPermIds) {
    await prisma.rolePermission.delete({ where: { id } }).catch(() => {});
  }
});

describe('ProjectAssignment — project side', () => {
  it('assigns an employee at 60% from the project master', async () => {
    const { POST } = await import('@/app/api/masters/projects/[id]/assignments/route');
    const res = await POST(
      req(`http://localhost/api/masters/projects/${projectA}/assignments`, {
        method: 'POST',
        body: { employeeId, contributionPercent: 60, effectiveFrom: '2026-01-01', effectiveTo: '2026-12-31', batchName: 'Batch 1' },
      }),
      projCtx(projectA)
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    firstAssignmentId = body.id;
    expect(body.contributionPercent).toBe(60);
    expect(body.effectiveFrom).toBe('2026-01-01');
    expect(body.batchName).toBe('Batch 1');
    expect(body.employeeId).toBe(employeeId);
  });

  it('blocks the same employee on the same project for an overlapping period', async () => {
    const { POST } = await import('@/app/api/masters/projects/[id]/assignments/route');
    const res = await POST(
      req(`http://localhost/api/masters/projects/${projectA}/assignments`, {
        method: 'POST',
        body: { employeeId, contributionPercent: 10, effectiveFrom: '2026-06-01' },
      }),
      projCtx(projectA)
    );
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/already assigned/);
  });

  it('blocks a second project that would push the overlapping total over 100%', async () => {
    const { POST } = await import('@/app/api/masters/projects/[id]/assignments/route');
    const res = await POST(
      req(`http://localhost/api/masters/projects/${projectB}/assignments`, {
        method: 'POST',
        body: { employeeId, contributionPercent: 50, effectiveFrom: '2026-06-01', effectiveTo: '2026-08-31' },
      }),
      projCtx(projectB)
    );
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/only 40% is available/);
  });

  it('allows the second project at exactly the remaining 40%', async () => {
    const { POST } = await import('@/app/api/masters/projects/[id]/assignments/route');
    const res = await POST(
      req(`http://localhost/api/masters/projects/${projectB}/assignments`, {
        method: 'POST',
        body: { employeeId, contributionPercent: 40, effectiveFrom: '2026-06-01', effectiveTo: '2026-08-31' },
      }),
      projCtx(projectB)
    );
    expect(res.status).toBe(201);
  });

  it('lists the project assignments with the live count on the master list', async () => {
    const { GET } = await import('@/app/api/masters/projects/[id]/assignments/route');
    const res = await GET(req(`http://localhost/api/masters/projects/${projectA}/assignments`), projCtx(projectA));
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data).toHaveLength(1);
    expect(data[0].employeeCode).toBeTruthy();

    const { GET: listProjects } = await import('@/app/api/masters/projects/route');
    const listRes = await listProjects(req('http://localhost/api/masters/projects?search=PASG-A&limit=5'));
    const list = await listRes.json();
    const rowA = list.data.find((p: { id: number }) => p.id === projectA);
    expect(rowA.assignedCount).toBe(1);
  });

  it('refuses to deactivate a project with a live assignment', async () => {
    const { PUT } = await import('@/app/api/masters/projects/[id]/route');
    const res = await PUT(
      req(`http://localhost/api/masters/projects/${projectA}`, {
        method: 'PUT',
        body: { code: 'PASG-A', name: 'Assignment Alpha', isActive: false },
      }),
      { params: Promise.resolve({ id: String(projectA) }) }
    );
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/currently assigned/);
  });
});

describe('ProjectAssignment — employee side', () => {
  it('shows both assignments on the employee profile route', async () => {
    const { GET } = await import('@/app/api/employees/[id]/projects/route');
    const res = await GET(req(`http://localhost/api/employees/${employeeId}/projects`), empCtx(employeeId));
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.map((r: { projectId: number }) => r.projectId).sort()).toEqual([projectA, projectB].sort());
    expect(data.every((r: { projectCode: string }) => r.projectCode.startsWith('PASG-'))).toBe(true);
  });

  it('edits the first assignment down to 40% (its own row is excluded from the check)', async () => {
    const { PUT } = await import('@/app/api/employees/[id]/projects/[recordId]/route');
    const res = await PUT(
      req(`http://localhost/api/employees/${employeeId}/projects/${firstAssignmentId}`, {
        method: 'PUT',
        body: { projectId: projectA, contributionPercent: 40, effectiveFrom: '2026-01-01', effectiveTo: '2026-12-31', batchName: 'Batch 1' },
      }),
      empRowCtx(employeeId, firstAssignmentId)
    );
    expect(res.status).toBe(200);
    expect((await res.json()).contributionPercent).toBe(40);
  });

  it('rejects a body with Effective To before Effective From', async () => {
    const { POST } = await import('@/app/api/employees/[id]/projects/route');
    const res = await POST(
      req(`http://localhost/api/employees/${employeeId}/projects`, {
        method: 'POST',
        body: { projectId: projectA, contributionPercent: 10, effectiveFrom: '2027-02-01', effectiveTo: '2027-01-01' },
      }),
      empCtx(employeeId)
    );
    expect(res.status).toBe(400);
  });

  it('removes an assignment and it disappears from the project side too', async () => {
    const { DELETE } = await import('@/app/api/employees/[id]/projects/[recordId]/route');
    const res = await DELETE(
      req(`http://localhost/api/employees/${employeeId}/projects/${firstAssignmentId}`, { method: 'DELETE' }),
      empRowCtx(employeeId, firstAssignmentId)
    );
    expect(res.status).toBe(200);

    const { GET } = await import('@/app/api/masters/projects/[id]/assignments/route');
    const listRes = await GET(req(`http://localhost/api/masters/projects/${projectA}/assignments`), projCtx(projectA));
    expect((await listRes.json()).data).toHaveLength(0);
  });
});
