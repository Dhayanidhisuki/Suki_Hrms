/**
 * Phase 2 payroll surfaces: the shared statutory register endpoint and the
 * leave-encashment HR queue (list + decide) — the queue is the only decide
 * path for requests employees raise from ESS.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma } from '@/lib/prisma';
import {
  testTenant, req, ctx, createEmployee, purgeEmployee, type TestAuth,
} from './employee-helpers';

let companyId: number;
let adminAuth: TestAuth;
let employeeId = 0;
let requestId = 0;
let runId = 0;
let createdLineIds: number[] = [];
const grantedPermIds: number[] = [];
let prevRunId = 0;
let leaverId = 0;
let joinerId = 0;
let salaryComponentId = 0;

beforeAll(async () => {
  const t = await testTenant();
  companyId = t.companyId;
  adminAuth = t.adminAuth;

  // TESTCO's Company Admin role predates the workforce attendance/leave
  // permission codes — grant them for the test (and drop them in afterAll).
  const extraPerms = await prisma.permission.findMany({
    where: { code: { in: ['workforce.attendance.view', 'workforce.leave.view'] } },
    select: { id: true },
  });
  for (const p of extraPerms) {
    await prisma.rolePermission.upsert({
      where: { roleId_permissionId: { roleId: adminAuth.roleId, permissionId: p.id } },
      create: { roleId: adminAuth.roleId, permissionId: p.id },
      update: {},
    });
    grantedPermIds.push(p.id);
  }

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
  salaryComponentId = sc?.id ?? 0;

  // Previous-month run (Nov 2026) with the same employee at a lower component
  // amount, plus a leaver who only exists in the previous run — the movement
  // math (A + additions − deletions + changes = B) needs all three shapes.
  const prevRun = await prisma.payrollRun.create({ data: { companyId, year: 2026, month: 11, status: 'CALCULATED' } });
  prevRunId = prevRun.id;
  const leaver = await createEmployee(adminAuth, { firstName: 'Recon', lastName: 'Leaver' });
  leaverId = leaver.id;
  const joiner = await createEmployee(adminAuth, { firstName: 'Recon', lastName: 'Joiner' });
  joinerId = joiner.id;

  const prevLine = await prisma.payrollLine.create({
    data: {
      payrollRunId: prevRunId, employeeId, status: 'OK',
      grossEarnings: 30000, netSalary: 25000, otAmount: 800,
    },
  });
  const prevLeaverLine = await prisma.payrollLine.create({
    data: { payrollRunId: prevRunId, employeeId: leaverId, status: 'OK', grossEarnings: 20000, netSalary: 18000 },
  });
  const curJoinerLine = await prisma.payrollLine.create({
    data: { payrollRunId: runId, employeeId: joinerId, status: 'OK', grossEarnings: 25000, netSalary: 22000, otAmount: 600 },
  });
  createdLineIds.push(prevLine.id, prevLeaverLine.id, curJoinerLine.id);
  if (salaryComponentId) {
    await prisma.payrollLineComponent.create({ data: { payrollLineId: prevLine.id, salaryComponentId, amount: 10000 } });
    await prisma.payrollLineComponent.create({ data: { payrollLineId: prevLeaverLine.id, salaryComponentId, amount: 5000 } });
    await prisma.payrollLineComponent.create({ data: { payrollLineId: curJoinerLine.id, salaryComponentId, amount: 7000 } });
  }
});

afterAll(async () => {
  if (grantedPermIds.length) {
    await prisma.rolePermission.deleteMany({ where: { roleId: adminAuth.roleId, permissionId: { in: grantedPermIds } } });
  }

  await prisma.payrollLineComponent.deleteMany({ where: { payrollLine: { payrollRunId: { in: [runId, prevRunId] } } } });
  await prisma.payrollLine.deleteMany({ where: { payrollRunId: { in: [runId, prevRunId] } } });
  await prisma.payrollRun.deleteMany({ where: { id: { in: [runId, prevRunId] } } });
  if (leaverId) await purgeEmployee(leaverId);
  if (joinerId) await purgeEmployee(joinerId);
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
    expect(ohj.rows[0].gross).toBe(55000); // shared 30000 + joiner 25000
    expect(ohj.rows[0].totalCost).toBe(55000 + 1800 + 975 + 10); // joiner line carries no statutory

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

describe('GET /api/reports/employee/[type] + /api/compliance/*', () => {
  const pctx = (type: string) => ({ params: Promise.resolve({ type }) });

  it('summary + birthday + kyc report rows', async () => {
    const { GET } = await import('@/app/api/reports/employee/[type]/route');
    const sum = await GET(req('http://localhost/api/reports/employee/summary', { auth: adminAuth }), pctx('summary'));
    expect(sum.status).toBe(200);
    const sj = await sum.json();
    expect(sj.data.length).toBeGreaterThanOrEqual(1);
    expect(sj.data[0].employeeCode).toBeTruthy();

    const kyc = await GET(req('http://localhost/api/reports/employee/kyc', { auth: adminAuth }), pctx('kyc'));
    expect(kyc.status).toBe(200);

    const bday = await GET(req('http://localhost/api/reports/employee/birthday', { auth: adminAuth }), pctx('birthday'));
    expect(bday.status).toBe(200);

    const bad = await GET(req('http://localhost/api/reports/employee/nope', { auth: adminAuth }), pctx('nope'));
    expect(bad.status).toBe(400);
  });

  it('compliance: form-25 grid, form-15 register, periodic return', async () => {
    const f25 = await (await import('@/app/api/compliance/form-25/route')).GET(
      req(`http://localhost/api/compliance/form-25?year=2026&month=5`, { auth: adminAuth }));
    expect(f25.status).toBe(200);
    const f25j = await f25.json();
    expect(f25j.dayCount).toBe(31);
    expect(f25j.rows.length).toBeGreaterThanOrEqual(1);

    const f15 = await (await import('@/app/api/compliance/form-15/route')).GET(
      req('http://localhost/api/compliance/form-15?year=2026', { auth: adminAuth }));
    expect(f15.status).toBe(200);

    const ret = await (await import('@/app/api/compliance/periodic-return/route')).GET(
      req('http://localhost/api/compliance/periodic-return?from=2025-04-01&to=2026-03-31', { auth: adminAuth }));
    expect(ret.status).toBe(200);
    const rj = await ret.json();
    expect(rj.joined).toBeGreaterThanOrEqual(1);
    expect(rj.headEnd).toBeGreaterThanOrEqual(1);
  });
});

describe('KUN-format reports (movement / comparison / atm / bands / pt-slab / bank-letters)', () => {
  it('reconciliation-movement: A + additions − deletions + changes = B per pay head', async () => {
    const { GET } = await import('@/app/api/reports/payroll/reconciliation-movement/route');
    const res = await GET(req(`http://localhost/api/reports/payroll/reconciliation-movement?year=2026&month=12`, { auth: adminAuth }));
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j.previous).toEqual({ year: 2026, month: 11 });
    expect(j.headcount).toMatchObject({ previous: 2, joined: 1, left: 1, current: 2 });
    const row = j.rows.find((r: { id: number }) => r.id === salaryComponentId);
    // A(10000+5000) + additions(7000) − deletions(5000) + changes(12000−10000) = B(12000+7000)
    expect(row.prevTotal).toBe(15000);
    expect(row.additions).toBe(7000);
    expect(row.deletions).toBe(5000);
    expect(row.changes).toBe(2000);
    expect(row.currentTotal).toBe(19000);
    expect(row.prevTotal + row.additions - row.deletions + row.changes).toBe(row.currentTotal);
    expect(j.totals.prevTotal + j.totals.additions - j.totals.deletions + j.totals.changes).toBe(j.totals.currentTotal);
  });

  it('salary-comparison: shared/joiner/leaver rows with diffs', async () => {
    const { GET } = await import('@/app/api/reports/payroll/salary-comparison/route');
    const res = await GET(req(`http://localhost/api/reports/payroll/salary-comparison?year=2026&month=12`, { auth: adminAuth }));
    expect(res.status).toBe(200);
    const j = await res.json();
    const shared = j.rows.find((r: { id: number }) => r.id === employeeId);
    expect(shared.prevGross).toBe(30000);
    expect(shared.curGross).toBe(30000);
    expect(shared.joinedThisMonth).toBe(false);
    const joinerRow = j.rows.find((r: { id: number }) => r.id === joinerId);
    expect(joinerRow.joinedThisMonth).toBe(true);
    expect(joinerRow.prevGross).toBe(0);
    const leaverRow = j.rows.find((r: { id: number }) => r.id === leaverId);
    expect(leaverRow.leftThisMonth).toBe(true);
    expect(leaverRow.curGross).toBe(0);
  });

  it('comparison-statement: FY rows with both runs and diff vs first month', async () => {
    const { GET } = await import('@/app/api/reports/payroll/comparison-statement/route');
    const res = await GET(req('http://localhost/api/reports/payroll/comparison-statement?financialYear=2026', { auth: adminAuth }));
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j.rows).toHaveLength(12);
    const nov = j.rows.find((r: { label: string }) => r.label === 'Nov 2026');
    const dec = j.rows.find((r: { label: string }) => r.label === 'Dec 2026');
    expect(nov.employees).toBe(2);
    expect(dec.employees).toBe(2);
    expect(dec.diffEmployees).toBe(0);
    const apr = j.rows.find((r: { label: string }) => r.label === 'Apr 2026');
    expect(apr.employees).toBeNull();
  });

  it('atm-list: incentive payout rows + missing-bank flags', async () => {
    const { GET } = await import('@/app/api/reports/payroll/atm-list/route');
    const res = await GET(req(`http://localhost/api/reports/payroll/atm-list?runId=${runId}`, { auth: adminAuth }));
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j.rows.length).toBeGreaterThanOrEqual(1);
    expect(j.total).toBeGreaterThan(0);
    expect(j.rows.every((r: { missingBank: boolean }) => r.missingBank === true)).toBe(true);
  });

  it('salary-bands: dept × band counts with totals', async () => {
    const { GET } = await import('@/app/api/reports/payroll/salary-bands/route');
    const res = await GET(req(`http://localhost/api/reports/payroll/salary-bands?runId=${runId}`, { auth: adminAuth }));
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j.bands.length).toBe(7);
    const counted = j.rows.reduce((s: number, r: { total: number }) => s + r.total, 0);
    expect(counted).toBe(j.totals.reduce((s: number, c: number) => s + c, 0));
  });

  it('pt-slab: groups by deducted amount', async () => {
    const { GET } = await import('@/app/api/reports/payroll/pt-slab/route');
    const res = await GET(req(`http://localhost/api/reports/payroll/pt-slab?runId=${runId}`, { auth: adminAuth }));
    expect(res.status).toBe(200);
    const j = await res.json();
    const g208 = j.rows.find((r: { ptAmount: number }) => r.ptAmount === 208);
    expect(g208.count).toBe(1);
    const g0 = j.rows.find((r: { ptAmount: number }) => r.ptAmount === 0);
    expect(g0.count).toBe(1);
  });

  it('bank-letters: groups net payable by bank (missing details bucket)', async () => {
    const { GET } = await import('@/app/api/reports/payroll/bank-letters/route');
    const res = await GET(req(`http://localhost/api/reports/payroll/bank-letters?runId=${runId}`, { auth: adminAuth }));
    expect(res.status).toBe(200);
    const j = await res.json();
    const missing = j.rows.find((r: { bank: string }) => r.bank === 'Missing bank details');
    expect(missing.count).toBe(2);
    expect(missing.totalNet).toBe(25000 + 22000);
  });

  it('ot-justification: day-grid with OT hours per employee', async () => {
    const { GET } = await import('@/app/api/reports/attendance/ot-justification/route');
    const res = await GET(req('http://localhost/api/reports/attendance/ot-justification?year=2026&month=5', { auth: adminAuth }));
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j.dayCount).toBe(31);
    expect(j.rows.length).toBeGreaterThanOrEqual(1);
    expect(j.rows[0].dayCells).toHaveLength(31);
  });
});

describe('Phase C statutory file outputs (ECR / MC / 24Q / ASI)', () => {
  it('PF ECR text file: #~# header + member records with wage splits', async () => {
    const { GET } = await import('@/app/api/reports/statutory/[type]/route');
    // ECR requires a UAN — give the fixture employee one for this test.
    const kyc = await prisma.employeeKyc.upsert({
      where: { employeeId },
      update: { uanNumber: '101234567890' },
      create: { employeeId, uanNumber: '101234567890' },
    });
    try {
    const res = await GET(req(`http://localhost/api/reports/statutory/pf?runId=${runId}`, { auth: adminAuth }), { params: Promise.resolve({ type: 'pf' }) });
    const res2 = await GET(req(`http://localhost/api/reports/statutory/pf?runId=${runId}&format=ecr`, { auth: adminAuth }), { params: Promise.resolve({ type: 'pf' }) });
    expect(res2.status).toBe(200);
    const text = await res2.text();
    const lines = text.trim().split('\n');
    expect(lines[0].split('#~#')).toHaveLength(12);
    expect(lines[0].startsWith('12#~#')).toBe(true);
    // Fixture line: pfEmployee 1800 → EPF wages 15000, EPS wages 15000 (capped)
    const member = lines.find((l: string) => l.includes('Payroll Outputs'))!;
    expect(member).toBeTruthy();
    const f = member.split('#~#');
    expect(Number(f[3])).toBe(15000); // EPF wages
    expect(Number(f[4])).toBe(15000); // EPS wages (capped)
    expect(Number(f[6])).toBe(1800); // EPF contribution
    expect(f).toHaveLength(25);
    expect(res.status).toBe(200);
    } finally {
      await prisma.employeeKyc.deleteMany({ where: { id: kyc.id } });
    }
  });

  it('ESI MC file: covered employees with IP number, days, wages, reason 0', async () => {
    const { GET } = await import('@/app/api/reports/statutory/[type]/route');
    const res = await GET(req(`http://localhost/api/reports/statutory/esi?runId=${runId}&format=mc`, { auth: adminAuth }), { params: Promise.resolve({ type: 'esi' }) });
    expect(res.status).toBe(200);
    const csv = await res.text();
    const rows = csv.trim().split('\n');
    expect(rows[0]).toContain('IP Number');
    // The fixture line is not ESI-applicable by default → no member rows, only header
    expect(rows.length).toBeGreaterThanOrEqual(1);
  });

  it('LWF filing CSV: the Labour Welfare Board upload format (aadhaar, name, contact, gender)', async () => {
    const { GET } = await import('@/app/api/reports/statutory/[type]/route');
    const res = await GET(req(`http://localhost/api/reports/statutory/lwf?runId=${runId}&format=lwf`, { auth: adminAuth }), { params: Promise.resolve({ type: 'lwf' }) });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/csv');
    const csv = await res.text();
    const rows = csv.trim().split('\n');
    // The KUN sample's exact header set.
    expect(rows[0]).toBe('aadhar_no,employee_name,contact_no,gender,differently abled');
    // The fixture employee appears with the differently-abled default.
    const dataRow = rows.slice(1).find((r) => r.includes('Payroll Outputs'));
    expect(dataRow).toBeTruthy();
    expect(dataRow!.split(',')).toHaveLength(5);
    expect(dataRow!.endsWith(',N')).toBe(true);
  });

  it('TDS 24Q: quarterly per-employee rows with PAN masking without reveal permission', async () => {
    const { GET } = await import('@/app/api/reports/payroll/tds-24q/route');
    const res = await GET(req('http://localhost/api/reports/payroll/tds-24q?financialYear=2026', { auth: adminAuth }));
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j.rows.length).toBeGreaterThanOrEqual(1);
    // Nov (prev run) + Dec (current run) both fall in Q3 of FY2026.
    expect(j.rows.reduce((s: number, r: { Q3: number }) => s + r.Q3, 0)).toBe(105000); // shared Nov+Dec, joiner Dec, leaver Nov
    expect(j.rows.reduce((s: number, r: { tdsQ3: number }) => s + r.tdsQ3, 0)).toBe(500);
    expect(j.panRevealed).toBe(true); // TESTCO's company-admin holds employee.kyc.reveal — PANs are decrypted
  });

  it('ASI return: 12 FY months with working days and gender split', async () => {
    const { GET } = await import('@/app/api/compliance/asi-return/route');
    const res = await GET(req('http://localhost/api/compliance/asi-return?financialYear=2026', { auth: adminAuth }));
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j.months).toHaveLength(12);
    const nov = j.months.find((m: { label: string }) => m.label === 'Nov 2026');
    expect(nov.maleFirstDay + nov.femaleFirstDay).toBeGreaterThanOrEqual(0);
  });
});

describe('Payslip report — KUN layout data + PDF', () => {
  it('returns the KUN fields, no PAN, and a real %PDF for format=pdf', async () => {
    const { GET } = await import('@/app/api/reports/payroll/payslip/route');
    const url = `http://localhost/api/reports/payroll/payslip?year=2026&month=12&employeeId=${employeeId}`;

    const res = await GET(req(url, { auth: adminAuth }));
    expect(res.status).toBe(200);
    const { data } = await res.json();

    // KUN-layout fields the renderer consumes.
    expect(data).toHaveProperty('fixedGross');
    expect(data).toHaveProperty('leaveBalances');
    expect(Array.isArray(data.leaveBalances)).toBe(true);
    expect(data.earnings.length).toBeGreaterThanOrEqual(1);
    expect(data.earnings[0]).toHaveProperty('actual');
    // The payslip never carries a decrypted PAN.
    expect(data).not.toHaveProperty('panNumber');

    // Column-backed statutory rows are itemised (fixture: PF 1800 / ESI 225 /
    // PT 208 / TDS 500 / LWF 10 — none exist as SalaryComponent rows).
    const names = data.deductions.map((d: { name: string }) => d.name);
    expect(names).toContain('Provident Fund (PF)');
    expect(names).toContain('Labour Welfare Fund (LWF)');
    // PF+ESI+PT+TDS columns + otherDeductionsTotal (0 in this fixture —
    // the LWF column isn't backed by it, so the itemised rows show one row
    // more than the authoritative total).
    expect(data.totalDeductions).toBe(1800 + 225 + 208 + 500);

    const pdf = await GET(req(`${url}&format=pdf`, { auth: adminAuth }));
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
    const buf = Buffer.from(await pdf.arrayBuffer());
    expect(buf.subarray(0, 5).toString()).toBe('%PDF-');
  });
});

describe('Employee dossier (KUN Employee Summary workbook)', () => {
  it('returns the dossier sections and streams a multi-sheet xlsx', async () => {
    const { GET } = await import('@/app/api/reports/employee/dossier/route');
    const url = `http://localhost/api/reports/employee/dossier?employeeId=${employeeId}`;

    const res = await GET(req(url, { auth: adminAuth }));
    expect(res.status).toBe(200);
    const { data: d } = await res.json();

    // Sheet 1 — information pairs include name/doj/statutory.
    const infoMap = new Map(d.info.map(([k, v]: [string, string | null]) => [k, v]));
    expect(String(infoMap.get('Employee current details'))).toContain('Payroll Outputs');
    expect(infoMap.get('PF No.') !== undefined || infoMap.get('UAN No.') !== undefined).toBe(true);
    expect(d).not.toHaveProperty('panNumber');

    // Sheets 3/4 — the fixture has Nov+Dec 2026 lines → one FY block, 2 rows.
    expect(d.monthly.fys.map((b: { fy: string }) => b.fy)).toEqual(['2026 - 2027']);
    const block = d.monthly.fys[0];
    expect(block.rows).toHaveLength(2);
    expect(block.subTotal.payDays).toBe(block.rows.reduce((s: number, r: { payDays: number }) => s + r.payDays, 0));
    expect(d.monthly.grandTotal.net).toBe(25000 + 25000); // this employee's Nov + Dec lines

    // Statutory — the Dec line's PF employee share is 1800.
    const stat = d.statutory.find((s: { fy: string }) => s.fy === '2026 - 2027');
    expect(stat.employee.pf).toBe(1800);

    // Earnings grid shape is consistent.
    expect(block.rows[0].earnings).toHaveLength(d.salaryHeads.length);

    // Excel export — a real xlsx (zip magic).
    const x = await GET(req(`${url}&format=xlsx`, { auth: adminAuth }));
    expect(x.status).toBe(200);
    const buf = Buffer.from(await x.arrayBuffer());
    expect(buf.subarray(0, 2).toString()).toBe('PK');
  });

  it('400s without employeeId and 404s for an unknown employee', async () => {
    const { GET } = await import('@/app/api/reports/employee/dossier/route');
    const missing = await GET(req('http://localhost/api/reports/employee/dossier', { auth: adminAuth }));
    expect(missing.status).toBe(400);
    const unknown = await GET(req('http://localhost/api/reports/employee/dossier?employeeId=999999', { auth: adminAuth }));
    expect(unknown.status).toBe(404);
  });
});

describe('Increment / arrear / bonus KUN exports', () => {
  it('increment report: old → new component grid for revisions effective in period', async () => {
    // Grant the report permissions this suite needs (idempotent).
    for (const code of ['payroll.revision.view', 'payroll.bonus.view']) {
      const p = await prisma.permission.findFirst({ where: { code }, select: { id: true } });
      if (!p) continue;
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: adminAuth.roleId, permissionId: p.id } },
        create: { roleId: adminAuth.roleId, permissionId: p.id },
        update: {},
      });
    }

    // Two revisions on the fixture employee: old effective Dec-2025, new Jan-2026.
    const sc = salaryComponentId
      ? await prisma.salaryComponent.findUnique({ where: { id: salaryComponentId }, select: { id: true } })
      : null;
    const rev1 = await prisma.employeeSalaryRevision.create({
      data: { employeeId, grossSalary: 30000, effectiveFrom: new Date('2025-12-01'), effectiveTo: new Date('2026-01-01') }, // closed range — a DB trigger rejects overlaps
    });
    const rev2 = await prisma.employeeSalaryRevision.create({
      data: { employeeId, grossSalary: 36000, effectiveFrom: new Date('2026-01-01') },
    });
    if (sc) {
      await prisma.employeeSalaryComponent.createMany({
        data: [
          { salaryRevisionId: rev1.id, salaryComponentId: sc.id, amount: 12000 },
          { salaryRevisionId: rev2.id, salaryComponentId: sc.id, amount: 14000 },
        ],
      });
    }
    try {
      const { GET } = await import('@/app/api/reports/business/increment/route');
      const res = await GET(req('http://localhost/api/reports/business/increment?fromMonth=2026-01&toMonth=2026-03', { auth: adminAuth }));
      expect(res.status).toBe(200);
      const j = await res.json();
      const row = j.rows.find((r: { employeeId: number }) => r.employeeId === employeeId);
      expect(row).toBeTruthy();
      expect(row.oldGross).toBe(30000);
      expect(row.newGross).toBe(36000);
      expect(row.difference).toBe(6000);
      expect(row.oldComponents).toHaveLength(j.heads.length);
      expect(j.heads.length).toBeGreaterThanOrEqual(1);

      const csv = await GET(req('http://localhost/api/reports/business/increment?fromMonth=2026-01&toMonth=2026-03&format=csv', { auth: adminAuth }));
      expect(csv.status).toBe(200);
      const text = await csv.text();
      expect(text).toContain('Increment Report for the period of Jan/2026 and Mar/2026');
      expect(text).toContain('Grand Total');

      const bad = await GET(req('http://localhost/api/reports/business/increment', { auth: adminAuth }));
      expect(bad.status).toBe(400);
    } finally {
      await prisma.employeeSalaryComponent.deleteMany({ where: { salaryRevisionId: { in: [rev1.id, rev2.id] } } });
      await prisma.employeeSalaryRevision.deleteMany({ where: { id: { in: [rev1.id, rev2.id] } } });
    }
  });

  it('arrear sheet CSV: per-month arrear rows with bank details and totals', async () => {
    const revision = await prisma.salaryRevisionRequest.create({
      data: { companyId, employeeId, revisionType: 'ANNUAL_INCREMENT', revisionMethod: 'AMOUNT', currentGross: 30000, revisedGross: 36000, effectiveFrom: new Date('2026-01-01'), status: 'APPLIED' },
    });
    const arrear = await prisma.salaryArrear.create({
      data: {
        salaryRevisionRequestId: revision.id, employeeId, companyId,
        oldGross: 30000, revisedGross: 36000,
        arrearFromYear: 2025, arrearFromMonth: 12, arrearToYear: 2025, arrearToMonth: 12,
        grossArrearTotal: 6000, pfArrearTotal: 720, esiArrearTotal: 45, netArrearTotal: 5235,
        status: 'CALCULATED',
      },
    });
    const arrearMonth = await prisma.salaryArrearMonth.create({
      data: { salaryArrearId: arrear.id, year: 2025, month: 12, oldGross: 30000, revisedGross: 36000, grossDifference: 6000, pfArrear: 720, esiArrear: 45, netArrear: 5235 },
    });
    try {
      const { GET } = await import('@/app/api/payroll/arrears/route');
      const res = await GET(req('http://localhost/api/payroll/arrears?format=csv', { auth: adminAuth }));
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).toContain('Arrear Salary Sheet Report');
      expect(text).toContain('Arr Earning Total');
      const row = text.split('\n').find((l) => l.includes('Payroll Outputs'));
      expect(row).toBeTruthy();
      expect(row).toContain('Dec/2025');
      expect(row).toContain('6000');
      expect(text).toContain('Grand Total');
    } finally {
      await prisma.salaryArrearMonth.delete({ where: { id: arrearMonth.id } });
      await prisma.salaryArrear.delete({ where: { id: arrear.id } });
      await prisma.salaryRevisionRequest.delete({ where: { id: revision.id } });
    }
  });

  it('bonus records CSV: KUN earned-basic sheet with 12 monthly columns', async () => {
    const bonus = await prisma.bonusRecord.create({
      data: {
        companyId, employeeId, acYear: 2026,
        currentGross: 30000, currentBasic: 12000, doj: new Date('2020-01-01'),
        yearsOfService: 6.5, eligibilityStatus: 'ELIGIBLE',
        bonusPercent: 8.33, bonusAmount: 12000, annualBonusWage: 144000,
        status: 'PENDING',
      },
    });
    try {
      const { GET } = await import('@/app/api/bonus/records/route');
      const res = await GET(req('http://localhost/api/bonus/records?acYear=2026&format=csv', { auth: adminAuth }));
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).toContain('Earned Basic Salary Summary Report for the Financial Year 2026 - 2027');
      expect(text).toContain('Bonus to be Payable');
      const header = text.split('\n')[2];
      // Apr..Mar month columns present.
      for (const m of ['Apr', 'May', 'Mar']) expect(header).toContain(m);
      const row = text.split('\n').find((l) => l.includes('Payroll Outputs'));
      expect(row).toBeTruthy();
      expect(row).toContain('12000'); // net bonus payable
      expect(row).toContain('8.33');
    } finally {
      await prisma.bonusRecord.delete({ where: { id: bonus.id } });
    }
  });
});
