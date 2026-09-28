/**
 * Phase 2 payroll surfaces: the shared statutory register endpoint and the
 * leave-encashment HR queue (list + decide) — the queue is the only decide
 * path for requests employees raise from ESS.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma } from '@/lib/prisma';
import {
  testTenant, req, ctx, createUser, purgeUser, createEmployee, purgeEmployee, type TestAuth,
} from './employee-helpers';

let companyId: number;
let adminAuth: TestAuth;
let employeeId = 0;
let requestId = 0;
let runId = 0;
let createdLineIds: number[] = [];

beforeAll(async () => {
  const t = await testTenant();
  companyId = t.companyId;
  adminAuth = t.adminAuth;

  const emp = await createEmployee(adminAuth, { firstName: 'Payroll', lastName: 'Outputs' });
  employeeId = emp.id;

  const lm = await prisma.leaveMaster.findFirst({ where: { deletedAt: null, isActive: true }, select: { id: true } });
  const req_ = await prisma.leaveEncashmentRequest.create({
    data: {
      companyId, employeeId, leaveMasterId: lm!.id, leaveYear: '2026-27',
      daysRequested: 4, estimatedAmount: 4000, status: 'SUBMITTED',
    },
  });
  requestId = req_.id;

  // Minimal TESTCO run + one payable line for the register.
  const run = await prisma.payrollRun.create({
    data: { companyId, year: 2026, month: 12, status: 'CALCULATED' },
  });
  runId = run.id;
  const line = await prisma.payrollLine.create({
    data: {
      payrollRunId: runId, employeeId, status: 'OK',
      grossEarnings: 30000, pfEmployee: 1800, pfEmployer: 1800,
      esiEmployee: 225, esiEmployer: 975, professionalTax: 208, tds: 500, lwfAmount: 10,
      netSalary: 25000,
    },
  });
  createdLineIds = [line.id];

  // One GL component row so general-ledger has data.
  const sc = await prisma.salaryComponent.findFirst({ where: { type: 'earning', deletedAt: null }, select: { id: true } })
    ?? await prisma.salaryComponent.findFirst({ select: { id: true } });
  if (sc) await prisma.payrollLineComponent.create({ data: { payrollLineId: line.id, salaryComponentId: sc.id, amount: 12000 } });
});

afterAll(async () => {
  await prisma.payrollLineComponent.deleteMany({ where: { payrollLine: { payrollRunId: runId } } });
  await prisma.payrollLine.deleteMany({ where: { payrollRunId: runId } });
  await prisma.payrollRun.deleteMany({ where: { id: runId } });
  await prisma.leaveEncashmentRequest.deleteMany({ where: { id: requestId } });
  await purgeEmployee(employeeId);
});

describe('GET /api/reports/statutory/[type]', () => {
  it('aggregates a run\'s lines per type with totals; 400 on unknown type', async () => {
    const { GET } = await import('@/app/api/reports/statutory/[type]/route');
    const res = await GET(req(`http://localhost/api/reports/statutory/pf?runId=${runId}`, { auth: adminAuth }), { params: Promise.resolve({ type: 'pf' }) });
    expect(res.status).toBe(200);
    const j = await res.json();
    const row = j.rows.find((r: { employeeId: number }) => r.employeeId === employeeId);
    expect(row.employeeShare).toBe(1800);
    expect(row.employerShare).toBe(1800);
    expect(j.totals.total).toBe(3600);

    const tds = await GET(req(`http://localhost/api/reports/statutory/tds?runId=${runId}`, { auth: adminAuth }), { params: Promise.resolve({ type: 'tds' }) });
    const tj = await tds.json();
    expect(tj.rows[0].employeeShare).toBe(500);
    expect(tj.rows[0].employerShare).toBeNull();

    const bad = await GET(req(`http://localhost/api/reports/statutory/nope?runId=${runId}`, { auth: adminAuth }), { params: Promise.resolve({ type: 'nope' }) });
    expect(bad.status).toBe(400);
  });
});

describe('leave-encashment HR queue', () => {
  it('lists SUBMITTED requests; approve → APPROVED → queue → QUEUED_FOR_PAYROLL; reject needs reason', async () => {
    const { GET: list } = await import('@/app/api/payroll/leave-encashment/requests/route');
    const { POST: decide } = await import('@/app/api/payroll/leave-encashment/requests/[id]/decide/route');
    const url = 'http://localhost/api/payroll/leave-encashment/requests';

    const listRes = await list(req(`${url}?status=SUBMITTED`, { auth: adminAuth }));
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    expect(listJson.data.some((r: { id: number }) => r.id === requestId)).toBe(true);

    // Reject requires a ≥10-char reason.
    const badReject = await decide(req(`${url}/${requestId}/decide`, { method: 'POST', auth: adminAuth, body: { action: 'reject' } }), ctx(requestId));
    expect(badReject.status).toBe(400);

    const approve = await decide(req(`${url}/${requestId}/decide`, { method: 'POST', auth: adminAuth, body: { action: 'approve', daysApproved: 3 } }), ctx(requestId));
    expect(approve.status).toBe(200);
    const approved = await approve.json();
    expect(approved.status).toBe('APPROVED');
    expect(Number(approved.daysApproved)).toBe(3);
    // finalAmount scales off the estimate: 4000 × 3/4 = 3000.
    expect(Number(approved.finalAmount)).toBe(3000);

    const queue = await decide(req(`${url}/${requestId}/decide`, { method: 'POST', auth: adminAuth, body: { action: 'queue' } }), ctx(requestId));
    expect(queue.status).toBe(200);
    expect((await queue.json()).status).toBe('QUEUED_FOR_PAYROLL');

    // The row moved to the QUEUED bucket — QUEUED_FOR_PAYROLL is still
    // 'open' (payroll hasn't picked it up yet), but it leaves SUBMITTED.
    const after = await list(req(`${url}?status=QUEUED_FOR_PAYROLL`, { auth: adminAuth }));
    const afterJson = await after.json();
    expect(afterJson.data.some((r: { id: number }) => r.id === requestId)).toBe(true);
    const submitted = await list(req(`${url}?status=SUBMITTED`, { auth: adminAuth }));
    const submittedJson = await submitted.json();
    expect(submittedJson.data.every((r: { id: number }) => r.id !== requestId)).toBe(true);
  });
});

describe('GET /api/reports/finance/[type]', () => {
  const pctx = (type: string) => ({ params: Promise.resolve({ type }) });
  const base = 'http://localhost/api/reports/finance';

  it('groups cost-centre + salary-overhead, extracts GL, lists bank disbursal', async () => {
    const { GET } = await import('@/app/api/reports/finance/[type]/route');

    const oh = await GET(req(`${base}/salary-overhead?runId=${runId}`, { auth: adminAuth }), pctx('salary-overhead'));
    expect(oh.status).toBe(200);
    const ohj = await oh.json();
    expect(ohj.rows[0].gross).toBe(30000);
    expect(ohj.rows[0].totalCost).toBe(30000 + 1800 + 975 + 10);

    const gl = await GET(req(`${base}/general-ledger?runId=${runId}`, { auth: adminAuth }), pctx('general-ledger'));
    const glj = await gl.json();
    expect(glj.rows.length).toBeGreaterThanOrEqual(0);
    expect(glj.summary.earnings).toBeGreaterThanOrEqual(12000);

    const bank = await GET(req(`${base}/salary-to-bank?runId=${runId}`, { auth: adminAuth }), pctx('salary-to-bank'));
    const bankj = await bank.json();
    expect(bankj.rows[0].net).toBe(25000);
    expect(bankj.rows[0].missingBank).toBe(true);

    const bad = await GET(req(`${base}/nope?runId=${runId}`, { auth: adminAuth }), pctx('nope'));
    expect(bad.status).toBe(400);
  });
});

describe('GET /api/reports/business/attrition', () => {
  it('returns 12 FY months with joins/exits/attrition%', async () => {
    const { GET } = await import('@/app/api/reports/business/attrition/route');
    const res = await GET(req('http://localhost/api/reports/business/attrition?financialYear=2025', { auth: adminAuth }));
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j.months).toHaveLength(12);
    // The fixture employee's JobInfo joinDate (2026-01-01) counts as a join in Jan 2026 — FY2025 Q4.
    const jan = j.months.find((m: { label: string }) => m.label === 'Jan 2026');
    expect(jan.joined).toBeGreaterThanOrEqual(1);
  });
});
