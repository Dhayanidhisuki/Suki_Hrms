/** Admin acting at the Reporting Manager stage: admin only, own company only, never their own request, no other stage opened. */

import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Call = { model: string; op: string; args: Record<string, unknown> };
const db = vi.hoisted(() => ({
  answer: {} as Record<string, (args: never) => unknown>,
  calls: [] as { model: string; op: string; args: Record<string, unknown> }[],
}));

vi.mock('@/lib/prisma', () => {
  const prisma: unknown = new Proxy({}, {
    get: (_t, model: string) => {
      if (model === '$transaction') return async (fn: (tx: unknown) => unknown) => fn(prisma);
      return new Proxy({}, {
        get: (_m, op: string) => async (args: Record<string, unknown>) => {
          db.calls.push({ model, op, args });
          const answer = db.answer[`${model}.${op}`];
          if (answer) return answer(args as never);
          return op === 'findMany' ? [] : op === 'count' ? 0 : op === 'updateMany' ? { count: 1 } : op === 'update' ? { ...(args.data as object) } : null;
        },
      });
    },
  });
  return { prisma };
});
vi.mock('@/lib/ess/notifyRequest', () => ({ notifyEssRequest: async () => {}, formatPeriod: () => '' }));
vi.mock('@/lib/attendanceFreeze', () => ({ checkMonthNotFrozen: async () => null, checkRangeNotFrozen: async () => null }));
vi.mock('@/lib/rbac-employee', () => ({ checkSpecificPermission: async () => ({ status: 403 }) }));

import { NextRequest } from 'next/server';
import { canActOnStage } from './approvalChainEngine';
import { approve as engineApprove, reject as engineReject } from './platform/workflow/engine';
import { POST as approveOtClaim } from '@/app/api/workforce/ot-request/[id]/approve/route';
import { POST as rejectOtClaim } from '@/app/api/workforce/ot-request/[id]/reject/route';

const COMPANY = 7;
const ADMIN_USER = 10;
const ADMIN_EMP = 100;
const SUBJECT = 123;
const SUBJECT_USER = 1230;

const request = (role: string, body: unknown = {}) =>
  new NextRequest('http://localhost/x', {
    method: 'POST',
    headers: { 'x-user-id': String(ADMIN_USER), 'x-role-id': '3', 'x-role-code': role, 'x-company-id': String(COMPANY), 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
const stage = (approverType: string, over: object = {}) => ({ stageOrder: 1, approverType, approverRoleId: null, approverUserId: null, ...over });
const updates = () => db.calls.filter((c: Call) => c.op === 'update' || c.op === 'updateMany');

/** The employee the request belongs to: `userId` is their login, in company `companyId`. */
function subject(userId: number, companyId = COMPANY) {
  db.answer['employee.findUnique'] = () => ({ id: SUBJECT, userId, companyId, reportingManagerId: 55 });
  db.answer['employee.findFirst'] = (args: { where: { userId?: number; companyId?: number } }) => {
    if (args.where.userId != null) return { id: ADMIN_EMP }; // the caller's own employee record
    if (args.where.companyId != null && args.where.companyId !== companyId) return null;
    return { id: SUBJECT, userId, companyId, reportingManagerId: 55, secondReportingManagerId: null };
  };
}

beforeEach(() => {
  db.answer = {};
  db.calls.length = 0;
  subject(SUBJECT_USER);
});

describe('canActOnStage', () => {
  const ctx = (role: string) => ({ request: request(role), userId: ADMIN_USER, subjectEmployeeId: SUBJECT, hrPermission: 'workforce.leave.approve', managerLevel: 'any' as const });

  it("admin may act at the manager's stage; other roles only as the manager", async () => {
    expect(await canActOnStage(stage('REPORTING_MANAGER'), ctx('company-admin'))).toBe(true);
    expect(await canActOnStage(stage('REPORTING_MANAGER'), ctx('hr-admin'))).toBe(false);
  });

  it('never their own request', async () => {
    subject(ADMIN_USER);
    expect(await canActOnStage(stage('REPORTING_MANAGER'), ctx('company-admin'))).toBe(false);
  });

  it("does not open another role's or named person's stage", async () => {
    expect(await canActOnStage(stage('ROLE', { approverRoleId: 99 }), ctx('company-admin'))).toBe(false);
    expect(await canActOnStage(stage('SPECIFIC_USER', { approverUserId: 99 }), ctx('company-admin'))).toBe(false);
  });
});

describe('an OT claim on a Reporting Manager → HR flow', () => {
  const params = { params: Promise.resolve({ id: '5' }) };
  const pending = { id: 5, employeeId: SUBJECT, status: 'pending_manager', approvalStage: 1, date: new Date('2026-11-20'), requestedMinutes: 60, reason: 'x' };
  beforeEach(() => {
    db.answer['oTRequest.findUnique'] = () => pending;
    db.answer['oTRequest.findUniqueOrThrow'] = () => pending;
    db.answer['oTRequest.findMany'] = () => [pending];
    db.answer['approvalChainConfig.findMany'] = () => [stage('REPORTING_MANAGER'), stage('HR', { stageOrder: 2 })];
    db.answer['oTRequest.findFirst'] = (args: { where: { employee?: { companyId?: number } } }) => (args.where.employee?.companyId === COMPANY ? pending : null);
  });

  it('admin approves on the manager’s behalf: goes to HR, recorded under the admin', async () => {
    const res = await approveOtClaim(request('company-admin'), params);
    expect(res.status).toBe(200);
    expect(updates()).toEqual([expect.objectContaining({ model: 'oTRequest', args: expect.objectContaining({ data: expect.objectContaining({ status: 'pending_hr', approvalStage: 2, managerActionByUserId: ADMIN_USER }) }) })]);
  });

  it('admin rejects on the manager’s behalf', async () => {
    const res = await rejectOtClaim(request('company-admin', { rejectionReason: 'No' }), params);
    expect(res.status).toBe(200);
    expect(updates()[0]?.args.data).toMatchObject({ status: 'rejected' });
  });

  it.each(['hr-admin', 'employee'])('%s who is not the manager is still refused', async (role) => {
    expect((await approveOtClaim(request(role), params)).status).toBe(403);
    expect((await rejectOtClaim(request(role, { rejectionReason: 'No' }), params)).status).toBe(403);
    expect(updates()).toHaveLength(0);
  });

  it('refuses the admin’s own request', async () => {
    subject(ADMIN_USER);
    expect((await approveOtClaim(request('company-admin'), params)).status).toBe(403);
    expect((await rejectOtClaim(request('company-admin', { rejectionReason: 'No' }), params)).status).toBe(403);
    expect(updates()).toHaveLength(0);
  });

  it('refuses another company’s request', async () => {
    subject(SUBJECT_USER, 99);
    expect((await approveOtClaim(request('company-admin'), params)).status).toBe(404);
    expect(updates()).toHaveLength(0);
  });
});

describe('workflow engine (Transfer / Promotion / Designation Change)', () => {
  const actor = { userId: ADMIN_USER, employeeId: ADMIN_EMP, source: 'user' as const };
  const row = { id: 9, companyId: COMPANY, requestTypeCode: 'EMP_TRANSFER', currentStatus: 'Pending Approval', currentLevel: 1, requesterEmpId: 1, requesterUserId: 2, subjectEmpId: SUBJECT, matrixId: null };
  const slot = (approverRef: string) => ({ id: 77, requestId: 9, levelNo: 1, sequence: 1, approverRef, resolvedEmpId: 55, resolvedUserId: 550, status: 'Pending' });
  function setup(over: object = {}, ref = 'SUBJECT_MANAGER_L1') {
    db.answer['workflowRequest.findFirst'] = () => ({ ...row, ...over });
    db.answer['workflowRequestType.findFirst'] = () => ({ code: 'EMP_TRANSFER', allowDelegation: false, isActive: true });
    db.answer['workflowRequestType.findUnique'] = () => ({ code: 'EMP_TRANSFER', allowDelegation: false, isActive: true });
    db.answer['workflowSlot.findMany'] = () => [slot(ref)];
  }
  const slotDecisions = () => db.calls.filter((c: Call) => c.model === 'workflowSlot' && c.op === 'updateMany').map((c: Call) => c.args.data);
  // What follows the slot decision (matrix, notifications) is not under test here.
  const run = async (p: Promise<unknown>) => p.then(() => null, (e: { code?: string }) => e.code ?? null);

  it("admin decides the manager's slot, recorded as on the manager's behalf", async () => {
    setup();
    await run(engineReject(COMPANY, 9, actor, 'Not needed this year', { asManager: true }));
    expect(slotDecisions()).toEqual([expect.objectContaining({ status: 'Rejected', actedByUserId: ADMIN_USER, onBehalfOfEmpId: 55 })]);
  });

  it('refused without the admin option', async () => {
    setup();
    expect(await run(engineApprove(COMPANY, 9, actor))).toBe('WF-FORBIDDEN-403');
    expect(slotDecisions()).toEqual([]);
  });

  it.each([
    ['raised by the admin (employee)', { requesterEmpId: ADMIN_EMP }],
    ['raised by the admin (login)', { requesterUserId: ADMIN_USER }],
    ['about the admin', { subjectEmpId: ADMIN_EMP }],
  ])('refused when the request is %s', async (_label, over) => {
    setup(over);
    expect(await run(engineApprove(COMPANY, 9, actor, undefined, { asManager: true }))).toBe('WF-FORBIDDEN-403');
    expect(slotDecisions()).toEqual([]);
  });

  it("does not open another approver's slot", async () => {
    setup({}, 'hr-admin');
    expect(await run(engineApprove(COMPANY, 9, actor, undefined, { asManager: true }))).toBe('WF-FORBIDDEN-403');
    expect(slotDecisions()).toEqual([]);
  });
});

describe('every route that lets an admin act as the manager', () => {
  const API = path.resolve(__dirname, '../app/api');
  const routes: string[] = [];
  (function walk(d: string) {
    for (const f of fs.readdirSync(d)) {
      const p = path.join(d, f);
      if (fs.statSync(p).isDirectory()) walk(p);
      // OT routes reach the admin rule through the approval chain engine (canActOnStage).
      else if (f === 'route.ts') {
        const code = fs.readFileSync(p, 'utf8');
        // The list routes also align the queues but decide nothing: only approve / reject count.
        const otDecision = (d.endsWith('approve') || d.endsWith('reject')) && (code.includes('await alignWaitingOt(scope.companyId') || code.includes('await alignWaitingOtClaims(scope.companyId'));
        if (code.includes('isAdminRequest(request)') || otDecision) routes.push(p);
      }
    }
  })(API);

  it('finds them', () => expect(routes.length).toBeGreaterThanOrEqual(26));

  it.each(routes.map((r) => [path.relative(API, r).split(path.sep).join('/'), r]))('%s is company scoped and refuses self-approval', (rel, file) => {
    const code = fs.readFileSync(file, 'utf8');
    expect(code).toContain('getCompanyId(request)');
    expect(code).toMatch(/companyId: scope\.companyId|findEmployeeInCompany\([^)]*scope\.companyId\)|companyId !== scope\.companyId|\(scope\.companyId, id,/);
    // The workflow engine makes its own check (tested above).
    if (!rel.startsWith('platform/workflow/')) expect(code).toMatch(/await (refuseSelfApproval|isCallersOwnEmployee)\(request,/);
  });
});
