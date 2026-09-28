/**
 * Employees > Lifecycle — transfer request through the generic workflow
 * engine, end to end: HR raises an EMP_TRANSFER draft for a subject
 * employee, submits it, the subject's manager approves (L1), an hr-admin
 * countersigns (L2), and the handler applies the JobChange through the same
 * changeJob() the direct route uses.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma } from '@/lib/prisma';
import {
  testTenant, req, ctx, createUser, purgeUser, createEmployee, purgeEmployee, baseMasters,
  type TestAuth,
} from './employee-helpers';

const TYPE = 'EMP_TRANSFER';
const BASE = 'http://localhost/api/platform/workflow';

let companyId: number;
let adminAuth: TestAuth;
let hrRoleId: number;
let managerUser: TestAuth;
let managerEmpId = 0;
let managerUserId = 0;
let subjectEmpId = 0;
let requestId = 0;
let targetDeptId = 0;

beforeAll(async () => {
  const t = await testTenant();
  companyId = t.companyId;
  adminAuth = t.adminAuth;
  hrRoleId = t.hrRoleId;

  const mgr = await createEmployee(adminAuth, { firstName: 'Lifecycle', lastName: 'Manager' });
  managerEmpId = mgr.id;
  const mu = await createUser(companyId, hrRoleId, 'lifecycle-mgr');
  managerUserId = mu.id;
  managerUser = { userId: managerUserId, roleId: hrRoleId, companyId, roleCode: 'hr-admin' };
  await prisma.employee.update({ where: { id: managerEmpId }, data: { userId: managerUserId } });

  const sub = await createEmployee(adminAuth, { firstName: 'Lifecycle', lastName: 'Subject' });
  subjectEmpId = sub.id;
  await prisma.employee.update({ where: { id: subjectEmpId }, data: { reportingManagerId: managerEmpId } });

  const { department2 } = await baseMasters();
  targetDeptId = department2.id;
});

afterAll(async () => {
  if (requestId) {
    await prisma.workflowSlot.deleteMany({ where: { requestId } });
    await prisma.workflowAction.deleteMany({ where: { requestId } });
    await prisma.workflowRequest.deleteMany({ where: { id: requestId } });
  }
  await purgeEmployee(subjectEmpId);
  await purgeEmployee(managerEmpId);
  await purgeUser(managerUserId);
});

describe('employee lifecycle request → workflow engine → changeJob', () => {
  it('draft → submit lands on the subject manager\'s inbox at level 1', async () => {
    const { POST: createReq } = await import('@/app/api/platform/workflow/requests/route');
    const create = await createReq(req(`${BASE}/requests`, {
      method: 'POST',
      auth: adminAuth,
      body: {
        requestTypeCode: TYPE,
        sourceEntityType: 'EMPLOYEE',
        sourceEntityId: subjectEmpId,
        subjectEmpId,
        requesterEmpId: subjectEmpId, // admin raises on the subject's behalf
        title: 'Transfer — Lifecycle Subject',
        payload: { effectiveFrom: '2026-10-01', departmentId: targetDeptId },
      },
    }));
    expect(create.status).toBe(201);
    const draft = await create.json();
    requestId = draft.id;
    expect(draft.currentStatus).toBe('Draft');

    const { POST: submit } = await import('@/app/api/platform/workflow/requests/[id]/submit/route');
    const sub = await submit(req(`${BASE}/requests/${requestId}/submit`, { method: 'POST', auth: adminAuth }), ctx(requestId));
    expect(sub.status).toBe(200);
    const view = await sub.json();
    expect(view.currentStatus).toBe('Pending Approval');
    expect(view.currentLevel).toBe(1);
    // L1 resolves to SUBJECT_MANAGER_L1 — the subject's reporting manager.
    expect(view.slots.some((s: { levelNo: number; resolvedEmpId: number | null }) => s.levelNo === 1 && s.resolvedEmpId === managerEmpId)).toBe(true);

    const { GET: inbox } = await import('@/app/api/platform/workflow/inbox/route');
    const mine = await inbox(req(`${BASE}/inbox?requestTypeCode=${TYPE}&limit=50`, { auth: managerUser }));
    expect(mine.status).toBe(200);
    const box = await mine.json();
    expect(box.data.some((r: { id: number }) => r.id === requestId)).toBe(true);
  });

  it('L1 manager approves → level advances; L2 hr-admin approves → job change applies', async () => {
    expect(requestId).not.toBe(0);
    const { POST: approve } = await import('@/app/api/platform/workflow/requests/[id]/approve/route');

    const l1 = await approve(req(`${BASE}/requests/${requestId}/approve`, { method: 'POST', auth: managerUser, body: {} }), ctx(requestId));
    expect(l1.status).toBe(200);
    const mid = await l1.json();
    expect(mid.currentStatus).toBe('Pending Approval');
    expect(mid.currentLevel).toBe(2);

    // L2 is ROLE hr-admin — the manager's user holds that role, so they can
    // countersign too (different slot, not the same as requester).
    const l2 = await approve(req(`${BASE}/requests/${requestId}/approve`, { method: 'POST', auth: managerUser, body: {} }), ctx(requestId));
    expect(l2.status).toBe(200);
    const done = await l2.json();
    expect(done.currentStatus).toBe('Approved');

    // The handler applied the change through changeJob: a new current
    // JobInfo row carrying the target department + the request as reference.
    const jobs = await prisma.jobInfo.findMany({
      where: { employeeId: subjectEmpId },
      orderBy: { effectiveFrom: 'desc' },
    });
    const current = jobs.find((j) => j.effectiveTo === null);
    expect(current?.departmentId).toBe(targetDeptId);
    expect(current?.changeReason).toBe('TRANSFER');
    expect(current?.effectiveFrom.toISOString().slice(0, 10)).toBe('2026-10-01');
  });
});
