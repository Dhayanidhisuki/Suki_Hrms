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
  LOAN: [{ model: 'loan', where: { status: 'pending' } }],
  SALARY_REVISION: [{ model: 'salaryRevisionRequest', where: { status: { in: ['PENDING_MANAGER', 'PENDING_HR', 'PENDING_ADMIN', 'PENDING_APPROVER', 'HOLD'] } } }],
  OTHER_INCENTIVE: [{ model: 'doubleMachineIncentive', where: { status: { in: ['submitted', 'hold'] } } }],
  PERFORMANCE_INCENTIVE: [{ model: 'pmsIncentive', where: { status: 'pending_admin' } }],
  VISITOR_PASS: [{ model: 'visitorGatePass', where: { status: 'PENDING_APPROVAL' } }],
  TRAINING_NOMINATION: [{ model: 'trainingNomination', where: { status: 'PENDING' } }],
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

/** Whether a flow's pending requests are counted (Confirmation, Arrears, Document Verification aren't request queues). */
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
