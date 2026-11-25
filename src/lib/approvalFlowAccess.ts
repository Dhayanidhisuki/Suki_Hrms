/**
 * Live / Hold per approval flow (Masters > Approval Chain Configuration) and
 * who may see each flow's approval page.
 *
 *   HOLD — the flow's approval page is hidden from everyone (admin included),
 *          its ESS entry is hidden, and new requests are refused.
 *   LIVE — the approval page is visible only to the flow's approvers (the
 *          approvers set on the master, or its built-in ones) and to admin.
 *
 * No ApprovalFlowSetting row = LIVE.
 */

import { NextResponse } from 'next/server';
import { prisma } from './prisma';
import { empId } from './employeeId';
import { loadChain } from './approvalChainEngine';
import { APPROVAL_FLOWS, approvalPageFor, essPagesFor, hrPermissionFor } from './approvalFlows';

export type FlowStatus = 'LIVE' | 'HOLD';

export interface FlowCaller {
  userId: number;
  roleId: number | null;
  roleCode: string | null;
  isSuperAdmin: boolean;
}

export function callerFromHeaders(headers: Headers): FlowCaller {
  return {
    userId: Number(headers.get('x-user-id')) || 0,
    roleId: Number(headers.get('x-role-id')) || null,
    roleCode: headers.get('x-role-code'),
    isSuperAdmin: headers.get('x-is-superadmin') === 'true',
  };
}

export const isAdminCaller = (c: FlowCaller) => c.isSuperAdmin || c.roleCode === 'company-admin';

export async function flowStatuses(companyId: number): Promise<Map<string, FlowStatus>> {
  const rows = await prisma.approvalFlowSetting.findMany({ where: { companyId }, select: { module: true, status: true } });
  const map = new Map<string, FlowStatus>();
  for (const f of APPROVAL_FLOWS) map.set(f.code, 'LIVE');
  for (const r of rows) map.set(r.module, r.status === 'HOLD' ? 'HOLD' : 'LIVE');
  return map;
}

// ── Pending requests (a flow can't go on Hold while any are waiting) ────────
const PENDING_TWO_STAGE = { status: { in: ['pending_manager', 'pending_hr'] } };
// unscoped: the model has no company link at all (Recruitment, KPI revisions) — counted as its own list route does.
const PENDING: Record<string, { model: string; where: Record<string, unknown>; unscoped?: boolean }[]> = {
  LEAVE: [{ model: 'leaveApplication', where: PENDING_TWO_STAGE }],
  MISPUNCH: [{ model: 'mispunchCorrection', where: PENDING_TWO_STAGE }],
  ON_DUTY: [{ model: 'onDutyRequest', where: PENDING_TWO_STAGE }],
  WFH: [{ model: 'wfhRequest', where: PENDING_TWO_STAGE }],
  PERMISSION: [{ model: 'permissionRequest', where: PENDING_TWO_STAGE }],
  OT: [
    { model: 'dailyAttendance', where: { otApprovalStatus: { in: ['pending_manager', 'pending_hr'] } } },
    { model: 'oTRequest', where: PENDING_TWO_STAGE },
  ],
  LOM: [{ model: 'dailyAttendance', where: { lomApprovalStatus: 'pending' } }],
  LEAVE_CONFLICT: [{ model: 'dailyAttendance', where: { leaveConflictInTime: { not: null }, leaveConflictDecision: null } }],
  COMP_OFF: [{ model: 'compOffRequest', where: { status: 'pending' } }],
  OT_CONVERSION: [{ model: 'otConversionRequest', where: { status: 'pending' } }],
  SHIFT_CHANGE: [{ model: 'shiftChangeRequest', where: { status: 'pending' } }],
  BENEFIT_REQUEST: [{ model: 'benefitRequest', where: { status: 'PENDING' } }],
  LOAN: [{ model: 'loan', where: { status: 'pending' } }],
  ARREARS: [{ model: 'manualArrear', where: { status: 'PENDING' } }],
  SALARY_REVISION: [{ model: 'salaryRevisionRequest', where: { status: { in: ['PENDING_MANAGER', 'PENDING_HR', 'PENDING_ADMIN', 'PENDING_APPROVER', 'HOLD'] } } }],
  OTHER_INCENTIVE: [{ model: 'doubleMachineIncentive', where: { status: { in: ['submitted', 'hold'] } } }],
  PERFORMANCE_INCENTIVE: [{ model: 'pmsIncentive', where: { status: 'pending_admin' } }],
  VISITOR_PASS: [{ model: 'visitorGatePass', where: { status: 'PENDING_APPROVAL' } }],
  TRAINING_NOMINATION: [{ model: 'trainingNomination', where: { status: 'PENDING' } }],
  RECRUIT_HEADCOUNT: [{ model: 'headcountExtensionRequest', where: { status: { in: ['pending_manager', 'pending_hr'] } } }],
  TRAINING: [{ model: 'trainingNeedRequest', where: { status: 'SUBMITTED' } }],
  TRAINING_PLAN: [{ model: 'trainingPlan', where: { status: 'SUBMITTED' } }],
  TRAINING_EXTERNAL: [{ model: 'externalTraining', where: { status: { in: ['SUBMITTED', 'UNDER_REVIEW'] } } }],
  EMP_TRANSFER: [{ model: 'workflowRequest', where: { requestTypeCode: 'EMP_TRANSFER', currentStatus: { in: ['Submitted', 'PendingApproval'] } } }],
  EMP_PROMOTION: [{ model: 'workflowRequest', where: { requestTypeCode: 'EMP_PROMOTION', currentStatus: { in: ['Submitted', 'PendingApproval'] } } }],
  EMP_DESIGNATION_CHANGE: [{ model: 'workflowRequest', where: { requestTypeCode: 'EMP_DESIGNATION_CHANGE', currentStatus: { in: ['Submitted', 'PendingApproval'] } } }],
  RECRUIT_HIRING: [{ model: 'jobPosting', where: { status: 'Pending' }, unscoped: true }],
  RECRUIT_FINAL_SELECTION: [{ model: 'offerLetter', where: { status: 'Draft' }, unscoped: true }],
  RECRUIT_OFFER: [{ model: 'offerLetter', where: { status: 'Sent' }, unscoped: true }],
  RECRUIT_JOINING: [{ model: 'candidateJoining', where: { joiningStatus: 'Joining Approval' }, unscoped: true }],
  PAYROLL_RUN: [{ model: 'payrollRun', where: { status: { in: ['CALCULATED', 'VALIDATED', 'SUBMITTED'] } } }],
  FULL_AND_FINAL: [{ model: 'fnFSettlement', where: { status: { in: ['pending_manager', 'submitted'] } } }],
  LEAVE_ENCASHMENT: [{ model: 'leaveEncashmentRequest', where: { status: 'SUBMITTED' } }],
  TDS_DECLARATION: [{ model: 'tdsInvestmentDeclaration', where: { status: 'pending_hr' } }],
  BONUS: [{ model: 'bonusRecord', where: { status: 'CALCULATED' } }],
  GRATUITY: [{ model: 'gratuityRecord', where: { status: 'CALCULATED' } }],
  PETROL_ALLOWANCE: [{ model: 'petrolAllowanceEntry', where: { status: 'PENDING' } }],
  GNR: [{ model: 'gateNumberRegister', where: { status: { in: ['GNR_CREATED', 'AWAITING_AUTHORIZATION'] } } }],
  KPI_REVISION: [{ model: 'kpiRevision', where: { status: 'pending' }, unscoped: true }],
};

/** Whether a flow's pending requests are counted (Confirmation, Document Verification aren't request queues). */
export const pendingTracked = (code: string) => code in PENDING;

type Counter = { count: (args: { where: Record<string, unknown> }) => Promise<number> };

/** Requests still waiting for a decision in a flow, for this company. Unknown flows count 0. */
export async function pendingCount(companyId: number, code: string): Promise<number> {
  let total = 0;
  for (const q of PENDING[code] ?? []) {
    const delegate = (prisma as unknown as Record<string, Counter | undefined>)[q.model];
    if (!delegate) continue;
    // Scope to the company through the employee relation, else a companyId column.
    for (const scope of [{ employee: { companyId } }, { companyId }, ...(q.unscoped ? [{}] : [])]) {
      try {
        total += await delegate.count({ where: { ...q.where, ...scope } });
        break;
      } catch {
        // this model has no such relation / column — try the next scope
      }
    }
  }
  return total;
}

// ── The pending requests themselves (Masters > Approval Chain "N pending") ──
export interface PendingItem {
  id: number;
  who: string | null; // employee, candidate or the request's own title
  date: string | null; // the day / period the request is for
  status: string | null;
  detail: string | null;
  raisedAt: string | null;
}

type Finder = { findMany: (args: Record<string, unknown>) => Promise<Record<string, unknown>[]> };
const DATE_FIELDS = ['fromDate', 'startDate', 'date', 'attendanceDate', 'workedDate', 'requestedDate', 'effectiveFrom', 'visitDate'];
const TITLE_FIELDS = ['title', 'jobTitle', 'name', 'gnrNumber', 'passNumber'];
const STATUS_FIELDS = ['status', 'otApprovalStatus', 'lomApprovalStatus', 'currentStatus', 'joiningStatus'];
const day = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : null);

/** Up to `limit` requests still waiting in a flow, newest first, in a shape every flow shares. */
export async function pendingItems(companyId: number, code: string, limit = 200): Promise<PendingItem[]> {
  const raw: Record<string, unknown>[] = [];
  const statusOf = new Map<Record<string, unknown>, unknown>();
  for (const q of PENDING[code] ?? []) {
    const delegate = (prisma as unknown as Record<string, Finder | undefined>)[q.model];
    if (!delegate) continue;
    for (const scope of [{ employee: { companyId } }, { companyId }, ...(q.unscoped ? [{}] : [])]) {
      try {
        const rows = await delegate.findMany({ where: { ...q.where, ...scope }, orderBy: { id: 'desc' }, take: limit });
        const statusField = STATUS_FIELDS.find((f) => f in q.where);
        for (const r of rows) statusOf.set(r, statusField ? r[statusField] : undefined);
        raw.push(...rows);
        break;
      } catch {
        // this model has no such relation / column — try the next scope
      }
    }
  }

  const employeeIds = [...new Set(raw.map((r) => r.employeeId).filter((x): x is number => typeof x === 'number'))];
  const candidateIds = [...new Set(raw.map((r) => r.candidateId).filter((x): x is number => typeof x === 'number'))];
  const [employees, candidates] = await Promise.all([
    employeeIds.length
      ? prisma.employee.findMany({ where: { id: { in: employeeIds } }, select: { id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true } })
      : [],
    candidateIds.length ? prisma.candidate.findMany({ where: { id: { in: candidateIds } }, select: { id: true, firstName: true, lastName: true } }) : [],
  ]);
  const empName = new Map(employees.map((e) => [e.id, `${empId(e)} — ${e.firstName} ${e.lastName ?? ''}`.trim()]));
  const candName = new Map(candidates.map((c) => [c.id, `${c.firstName} ${c.lastName}`.trim()]));

  return raw.slice(0, limit).map((r) => {
    const title = TITLE_FIELDS.map((f) => r[f]).find((v) => typeof v === 'string' && v) as string | undefined;
    const who =
      (typeof r.employeeId === 'number' && empName.get(r.employeeId)) ||
      (typeof r.candidateId === 'number' && candName.get(r.candidateId)) ||
      title ||
      (typeof r.month === 'number' && typeof r.year === 'number' ? `Payroll ${String(r.month).padStart(2, '0')}/${r.year}` : null);
    const dateField = DATE_FIELDS.find((f) => r[f] instanceof Date);
    const toDate = day(r.toDate) ?? day(r.endDate);
    const date = dateField ? `${day(r[dateField])}${toDate && toDate !== day(r[dateField]) ? ` → ${toDate}` : ''}` : null;
    const status = ([statusOf.get(r), ...STATUS_FIELDS.map((f) => r[f])].find((v) => typeof v === 'string') as string | undefined) ?? null;
    const amount = ['bonusAmount', 'netAmount', 'amount', 'totalAmount'].map((f) => r[f]).find((v) => v != null);
    const detail =
      code === 'OT' && typeof r.otMinutesCalculated === 'number'
        ? `OT ${r.otMinutesApproved ?? r.otMinutesCalculated} min`
        : code === 'LOM' && typeof r.lateMinutes === 'number'
          ? `Late ${r.lateMinutes} min · Early out ${r.earlyOutMinutes ?? 0} min`
          : amount != null
            ? `₹${Number(amount).toLocaleString('en-IN')}`
            : ((['reason', 'remarks'].map((f) => r[f]).find((v) => typeof v === 'string' && v) as string | undefined) ?? null);
    return { id: Number(r.id), who: who || null, date, status, detail, raisedAt: day(r.createdAt) };
  });
}

// ── Who is an approver of a flow ────────────────────────────────────────────
interface CallerFacts {
  hasReports: boolean;
  permissions: Set<string>;
  roleIdByName: Map<string, number>;
}

async function factsFor(companyId: number, caller: FlowCaller): Promise<CallerFacts> {
  const [own, perms, roles] = await Promise.all([
    prisma.employee.findFirst({ where: { userId: caller.userId, deletedAt: null }, select: { id: true } }),
    caller.roleId
      ? prisma.rolePermission.findMany({
          where: { roleId: caller.roleId, role: { isActive: true, deletedAt: null }, permission: { isActive: true, deletedAt: null } },
          select: { permission: { select: { code: true } } },
        })
      : Promise.resolve([]),
    prisma.role.findMany({ where: { companyId, deletedAt: null }, select: { id: true, name: true } }),
  ]);
  const hasReports = own
    ? (await prisma.employee.count({ where: { reportingManagerId: own.id, deletedAt: null, isActive: true } })) > 0
    : false;
  return {
    hasReports,
    permissions: new Set(perms.map((p) => p.permission.code)),
    roleIdByName: new Map(roles.map((r) => [r.name.toLowerCase(), r.id])),
  };
}

async function isApprover(companyId: number, code: string, caller: FlowCaller, facts: CallerFacts): Promise<boolean> {
  const flow = APPROVAL_FLOWS.find((f) => f.code === code);
  if (!flow) return false;
  const chain = await loadChain(companyId, code);
  const stages = chain.length
    ? chain.map((s) => ({ type: s.approverType, roleId: s.approverRoleId, userId: s.approverUserId }))
    : flow.defaults.map((name) =>
        name === 'Reporting Manager'
          ? { type: 'REPORTING_MANAGER', roleId: null, userId: null }
          : name === 'HR'
            ? { type: 'HR', roleId: null, userId: null }
            : { type: 'ROLE', roleId: facts.roleIdByName.get(name.toLowerCase()) ?? null, userId: null }
      );
  const hrPerm = hrPermissionFor(code);
  for (const s of stages) {
    if (s.type === 'REPORTING_MANAGER' && facts.hasReports) return true;
    if (s.type === 'HR' && (hrPerm ? facts.permissions.has(hrPerm) : facts.permissions.size > 0)) return true;
    if (s.type === 'ROLE' && s.roleId != null && s.roleId === caller.roleId) return true;
    if (s.type === 'SPECIFIC_USER' && s.userId != null && s.userId === caller.userId) return true;
  }
  return false;
}

/**
 * Every approval page and ESS page this caller must not see:
 *   - an approval page is hidden unless at least one LIVE flow behind it is
 *     visible to the caller (admin, or one of that flow's approvers);
 *   - an ESS page is hidden while its flow is on HOLD.
 */
export async function hiddenPathsFor(companyId: number, caller: FlowCaller, onlyCodes?: string[]): Promise<string[]> {
  const statuses = await flowStatuses(companyId);
  const admin = isAdminCaller(caller);
  const facts = admin ? null : await factsFor(companyId, caller);
  const flows = onlyCodes ? APPROVAL_FLOWS.filter((f) => onlyCodes.includes(f.code)) : APPROVAL_FLOWS;

  const pageVisible = new Map<string, boolean>();
  const hidden = new Set<string>();
  for (const f of flows) {
    const live = statuses.get(f.code) !== 'HOLD';
    if (!live) for (const p of essPagesFor(f.code)) hidden.add(p);
    const page = approvalPageFor(f.code);
    if (!page) continue;
    const visible = live && (admin || (await isApprover(companyId, f.code, caller, facts!)));
    pageVisible.set(page, (pageVisible.get(page) ?? false) || visible);
  }
  for (const [page, visible] of pageVisible) if (!visible) hidden.add(page);
  return [...hidden];
}

/** The flows behind a page path (an approval page or an ESS page), for the server-side page check. */
export function flowsForPath(pathname: string): string[] {
  const matches = (prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);
  return APPROVAL_FLOWS.filter(
    (f) => (approvalPageFor(f.code) && matches(approvalPageFor(f.code)!)) || essPagesFor(f.code).some(matches)
  ).map((f) => f.code);
}

/** For request-creation APIs: a 403 while the flow is on Hold, else null. */
export async function flowOnHoldResponse(companyId: number, code: string): Promise<NextResponse | null> {
  const row = await prisma.approvalFlowSetting.findUnique({ where: { companyId_module: { companyId, module: code } }, select: { status: true } });
  if (row?.status !== 'HOLD') return null;
  const label = APPROVAL_FLOWS.find((f) => f.code === code)?.label ?? code;
  return NextResponse.json({ error: `${label} is blocked — new requests can't be raised right now.` }, { status: 403 });
}
