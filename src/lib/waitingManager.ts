/**
 * Requests still waiting for an employee's Reporting Manager, company-wide —
 * the admin's view-only list on the approval pages (2026-11-26).
 *
 * One entry per flow that has, or can be given on Masters > Approval Chain, a
 * Reporting Manager stage. Read-only: an admin approves or rejects on the manager's
 * behalf through each flow's own routes (src/lib/adminApproval.ts). The caller
 * (GET /api/approvals/waiting-manager) checks the caller is an admin and passes the
 * session's company.
 *
 * Two ways the pages use it:
 *   - pages whose queues are split by approver (Leave, Mispunch, ...) list it as
 *     its own section, leaving out what the admin already sees in their own
 *     "Pending My Approval" queue;
 *   - pages that already list every pending request (Loan, Salary Revision, ...)
 *     only read the manager's name for the rows they show (`includeOwn`).
 */

import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { empId } from './employeeId';
import { loadChain } from './approvalChainEngine';
import { loadOtPlanLite, otPayLimits } from './otPayable';
import { alignWaitingOt, alignWaitingOtClaims } from './otFlow';
import { inbox } from './platform/workflow/engine';
import { isReportingManagerRef } from './platform/workflow/resolve';
import { SLOT_STATUS, WF_STATUS } from './platform/workflow/types';
import type { RequestEdits } from './approvalEdits';
import { withLeaveEdits, withMispunchEdits, withOtClaimEdits, withOtEdits, withPermissionEdits } from './approvalRows';
import { leaveLabel } from './leave/leaveNames';

export const WAITING_FLOWS = [
  'LEAVE', 'MISPUNCH', 'ON_DUTY', 'WFH', 'PERMISSION', 'OT', 'SHIFT_CHANGE',
  'EMP_TRANSFER', 'EMP_PROMOTION', 'EMP_DESIGNATION_CHANGE', 'EMP_CONFIRMATION',
  'SALARY_REVISION', 'FULL_AND_FINAL', 'RECRUIT_HEADCOUNT',
  // Built-in approver is HR; a Reporting Manager stage exists only when set on Masters > Approval Chain.
  'LOAN', 'COMP_OFF', 'OT_CONVERSION', 'LOM', 'TRAINING_NOMINATION', 'TRAINING', 'TRAINING_EXTERNAL',
] as const;
export type WaitingFlow = (typeof WAITING_FLOWS)[number];
export const isWaitingFlow = (v: string | null | undefined): v is WaitingFlow => (WAITING_FLOWS as readonly string[]).includes(v ?? '');

/**
 * The values an admin may change before approving on the manager's behalf
 * (2026-11-29) — the same boxes as the flow's own page. Times are wall-clock
 * ISO strings (read with UTC fields).
 */
export interface WaitingEdit {
  edits: RequestEdits;
  // Mis-punch
  inTime?: string | null;
  outTime?: string | null;
  deviceInTime?: string | null;
  deviceOutTime?: string | null;
  // Permission
  fromTime?: string | null;
  toTime?: string | null;
  // Leave
  leaveLabel?: string;
  proposalSummary?: string | null;
  // OT day / OT claim
  otFrom?: string | null;
  otFromNote?: string;
  otTo?: string | null;
  totalWorkedMinutes?: number;
  payMinutes?: number;
  maxPayMinutes?: number;
  compOffOnly?: boolean;
  creditDays?: number | null;
  policyCreditDays?: number | null;
}

export interface WaitingRow {
  /** Values the admin may change in the row (Leave, Mis-punch, Permission, OT). */
  edit?: WaitingEdit;
  /** The request's id; 'request-<id>' for an OT claim raised by the employee (the other OT rows are attendance days). */
  key: string;
  id: number;
  employeeId: number | null;
  employeeCode: string;
  employeeName: string;
  /** What is being asked for: the leave type, the shift, the amount, ... */
  detail: string | null;
  /** YYYY-MM-DD */
  fromDate: string | null;
  toDate: string | null;
  reason: string | null;
  requestedAt: string | null;
  managerId: number | null;
  /** null = the employee has no reporting manager, so nobody can act on this stage. */
  managerName: string | null;
  /** The manager is deactivated or removed — the request is stuck until a new one is set. */
  managerInactive: boolean;
  /** False for the caller's own request — nobody decides their own. The approve / reject routes check it again. */
  canAct: boolean;
}

export interface WaitingCaller {
  userId: number;
  /** The admin's own employee record, when the login has one. */
  employeeId: number | null;
}

export interface WaitingOptions {
  /** Also return requests waiting for the caller (normally listed in their own queue). */
  includeOwn?: boolean;
}

const EMPLOYEE_SELECT = {
  id: true, userId: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true, reportingManagerId: true,
  reportingManager: { select: { id: true, firstName: true, lastName: true, isActive: true, deletedAt: true } },
} as const;

interface Person { firstName: string; lastName: string | null }
interface EmployeeLite extends Person {
  id: number; userId: number | null; employeeCode: string; oldEmployeeCode: string | null; reportingManagerId: number | null;
  reportingManager: (Person & { id: number; isActive: boolean; deletedAt: Date | null }) | null;
}

const fullName = (p: Person) => `${p.firstName} ${p.lastName ?? ''}`.trim();
const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const inr = (v: unknown) => `₹${Number(v).toLocaleString('en-IN')}`;
const clock = (d: Date | null | undefined) => {
  if (!d) return '—';
  const h = d.getUTCHours();
  return `${h % 12 === 0 ? 12 : h % 12}:${String(d.getUTCMinutes()).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
};
const hm = (minutes: number) => (minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`);

type RowParts = Partial<Pick<WaitingRow, 'key' | 'detail' | 'fromDate' | 'toDate' | 'reason' | 'requestedAt' | 'edit'>>;

function toRow(id: number, e: EmployeeLite | null | undefined, parts: RowParts): WaitingRow {
  const m = e?.reportingManager ?? null;
  return {
    key: String(id), id,
    employeeId: e?.id ?? null,
    employeeCode: e ? empId(e) : '',
    employeeName: e ? fullName(e) : '—',
    detail: null, fromDate: null, toDate: null, reason: null, requestedAt: null,
    managerId: m?.id ?? null,
    managerName: m ? fullName(m) : null,
    managerInactive: m ? !m.isActive || m.deletedAt != null : false,
    canAct: true, // set by listWaitingForManager
    ...parts,
  };
}

/** Stage numbers of a flow's configured chain: the Reporting Manager ones and the rest. */
async function managerStages(companyId: number, module: string) {
  const chain = await loadChain(companyId, module);
  return {
    configured: chain.length > 0,
    first: chain[0]?.stageOrder ?? null,
    manager: chain.filter((s) => s.approverType === 'REPORTING_MANAGER').map((s) => s.stageOrder),
    other: chain.filter((s) => s.approverType !== 'REPORTING_MANAGER').map((s) => s.stageOrder),
  };
}

/** Employees of these ids, this company only — for flows whose table has no employee relation. */
async function employeesById(companyId: number, ids: (number | null | undefined)[]) {
  const wanted = [...new Set(ids.filter((x): x is number => typeof x === 'number'))];
  const rows: EmployeeLite[] = wanted.length
    ? await prisma.employee.findMany({ where: { id: { in: wanted }, companyId }, select: EMPLOYEE_SELECT })
    : [];
  return new Map(rows.map((e) => [e.id, e]));
}

export async function listWaitingForManager(
  companyId: number,
  flow: WaitingFlow,
  caller: WaitingCaller,
  opts: WaitingOptions = {}
): Promise<WaitingRow[]> {
  const rows = await load(companyId, flow, caller, opts);
  return rows.map((r) => (caller.employeeId != null && r.employeeId === caller.employeeId ? { ...r, canAct: false } : r));
}

async function load(companyId: number, flow: WaitingFlow, caller: WaitingCaller, opts: WaitingOptions): Promise<WaitingRow[]> {
  // Company scope on every query. SQL: "manager <> me" drops rows with no manager, so those are asked for explicitly.
  const inCompany: Prisma.EmployeeWhereInput = { companyId, deletedAt: null };
  const notMine: Prisma.EmployeeWhereInput = caller.employeeId != null && !opts.includeOwn
    ? { ...inCompany, OR: [{ reportingManagerId: null }, { reportingManagerId: { not: caller.employeeId } }] }
    : inCompany;
  const employee = { select: EMPLOYEE_SELECT };

  /** status = pending_manager, and the stage it carries (if any) is still a Reporting Manager one. */
  const atManager = async (module: string) => {
    const { other } = await managerStages(companyId, module);
    return {
      status: 'pending_manager',
      employee: notMine,
      ...(other.length ? { OR: [{ approvalStage: null }, { approvalStage: { notIn: other } }] } : {}),
    };
  };

  switch (flow) {
    case 'LEAVE': {
      const rows = await withLeaveEdits(
        await prisma.leaveApplication.findMany({
          where: await atManager('LEAVE'),
          include: { employee, leaveMaster: { select: { name: true, code: true } } },
          orderBy: { appliedAt: 'asc' },
        })
      );
      return rows.map((r) => toRow(r.id, r.employee, {
        detail: `${leaveLabel(r.leaveMaster)} · ${Number(r.numberOfDays)} day${Number(r.numberOfDays) === 1 ? '' : 's'}`,
        fromDate: day(r.fromDate), toDate: day(r.toDate), reason: r.reason, requestedAt: iso(r.appliedAt),
        edit: { edits: r.edits, leaveLabel: leaveLabel(r.leaveMaster), proposalSummary: r.proposalSummary },
      }));
    }
    case 'MISPUNCH': {
      const rows = await withMispunchEdits(
        await prisma.mispunchCorrection.findMany({ where: await atManager('MISPUNCH'), include: { employee }, orderBy: { appliedAt: 'asc' } })
      );
      return rows.map((r) => toRow(r.id, r.employee, {
        detail: `In ${clock(r.requestedInTime)} · Out ${clock(r.requestedOutTime)}`,
        fromDate: day(r.date), reason: r.reason, requestedAt: iso(r.appliedAt),
        edit: { edits: r.edits, inTime: iso(r.requestedInTime), outTime: iso(r.requestedOutTime), deviceInTime: iso(r.deviceInTime), deviceOutTime: iso(r.deviceOutTime) },
      }));
    }
    case 'ON_DUTY': {
      const rows = await prisma.onDutyRequest.findMany({ where: await atManager('ON_DUTY'), include: { employee }, orderBy: { appliedAt: 'asc' } });
      return rows.map((r) => toRow(r.id, r.employee, {
        detail: r.location, fromDate: day(r.fromDate), toDate: day(r.toDate), reason: r.purpose, requestedAt: iso(r.appliedAt),
      }));
    }
    case 'WFH': {
      const rows = await prisma.wfhRequest.findMany({ where: await atManager('WFH'), include: { employee }, orderBy: { appliedAt: 'asc' } });
      return rows.map((r) => toRow(r.id, r.employee, {
        detail: r.remarks, fromDate: day(r.fromDate), toDate: day(r.toDate), reason: r.reason, requestedAt: iso(r.appliedAt),
      }));
    }
    case 'PERMISSION': {
      const rows = await withPermissionEdits(
        await prisma.permissionRequest.findMany({ where: await atManager('PERMISSION'), include: { employee }, orderBy: { appliedAt: 'asc' } })
      );
      return rows.map((r) => toRow(r.id, r.employee, {
        detail: `${clock(r.fromTime)} – ${clock(r.toTime)} (${hm(Math.round(Number(r.hours) * 60))})`,
        fromDate: day(r.date), reason: r.reason, requestedAt: iso(r.appliedAt),
        edit: { edits: r.edits, fromTime: iso(r.fromTime), toTime: iso(r.toTime) },
      }));
    }
    case 'OT':
      return waitingOvertime(companyId, notMine, inCompany);
    case 'SHIFT_CHANGE': {
      const stages = await managerStages(companyId, 'SHIFT_CHANGE');
      if (stages.configured && stages.manager.length === 0) return [];
      const rows = await prisma.shiftChangeRequest.findMany({
        where: {
          status: 'pending',
          // With no chain set nobody's "Pending My Approval" lists these, so the admin's own team is kept here.
          employee: stages.configured ? notMine : inCompany,
          ...(stages.configured ? { currentStageOrder: { in: stages.manager } } : {}),
        },
        include: { employee, currentShiftMaster: { select: { code: true } }, requestedShiftMaster: { select: { code: true } } },
        orderBy: { createdAt: 'asc' },
      });
      return rows.map((r) => toRow(r.id, r.employee, {
        detail: `${r.currentShiftMaster?.code ?? '—'} → ${r.requestedShiftMaster.code}`,
        fromDate: day(r.requestedDate), reason: r.reason, requestedAt: iso(r.createdAt),
      }));
    }
    case 'EMP_TRANSFER':
    case 'EMP_PROMOTION':
    case 'EMP_DESIGNATION_CHANGE':
      return waitingLifecycle(companyId, flow, caller, opts);
    case 'EMP_CONFIRMATION': {
      // Same employees as the Confirmation page, until their manager has recommended.
      const rows = await prisma.employee.findMany({
        where: {
          ...notMine,
          status: 'active',
          jobInfos: { some: { effectiveTo: null, confirmationDate: null, managerRecommendation: null, probationEndDate: { not: null, lte: new Date() } } },
        },
        select: { ...EMPLOYEE_SELECT, jobInfos: { where: { effectiveTo: null }, take: 1, select: { probationEndDate: true } } },
        orderBy: { createdAt: 'asc' },
      });
      return rows.map((e) => toRow(e.id, e, { detail: 'Probation ended', fromDate: day(e.jobInfos[0]?.probationEndDate) }));
    }
    case 'SALARY_REVISION': {
      const { other } = await managerStages(companyId, 'SALARY_REVISION');
      const rows = await prisma.salaryRevisionRequest.findMany({
        where: {
          companyId, status: 'PENDING_MANAGER', employee: notMine,
          ...(other.length ? { OR: [{ approvalStage: null }, { approvalStage: { notIn: other } }] } : {}),
        },
        include: { employee }, orderBy: { createdAt: 'asc' },
      });
      return rows.map((r) => toRow(r.id, r.employee, {
        detail: `${inr(r.currentGross)} → ${inr(r.revisedGross)}`, fromDate: day(r.effectiveFrom), reason: r.remarks, requestedAt: iso(r.createdAt),
      }));
    }
    case 'FULL_AND_FINAL': {
      // A leaver's record may already be deactivated or removed, so only the company is checked.
      const rows = await prisma.fnFSettlement.findMany({
        where: { companyId, status: 'pending_manager', employee: { companyId } },
        include: { employee }, orderBy: { createdAt: 'asc' },
      });
      return rows.map((r) => toRow(r.id, r.employee, {
        detail: inr(r.netPayable), fromDate: day(r.lastWorkingDay), reason: r.remarks, requestedAt: iso(r.submittedAt ?? r.createdAt),
      })).filter((r) => keepOwn(r, caller, opts));
    }
    case 'RECRUIT_HEADCOUNT': {
      // Waits for the manager of whoever raised it.
      const { other } = await managerStages(companyId, 'RECRUIT_HEADCOUNT');
      const rows = await prisma.headcountExtensionRequest.findMany({
        where: {
          companyId, status: 'pending_manager',
          ...(other.length ? { OR: [{ approvalStage: null }, { approvalStage: { notIn: other } }] } : {}),
        },
        include: { subDepartment: { select: { name: true } } },
        orderBy: { createdAt: 'asc' },
      });
      const people = await employeesById(companyId, rows.map((r) => r.requesterEmployeeId));
      return rows
        .map((r) => toRow(r.id, r.requesterEmployeeId ? people.get(r.requesterEmployeeId) : null, {
          detail: `${r.subDepartment.name} +${r.extendBy}`, reason: r.reason, requestedAt: iso(r.createdAt),
        }))
        .filter((r) => keepOwn(r, caller, opts));
    }
    case 'LOAN': {
      const { manager } = await managerStages(companyId, 'LOAN');
      if (manager.length === 0) return [];
      const rows = await prisma.loan.findMany({
        where: { companyId, status: 'pending', approvalStage: { in: manager }, employee: notMine },
        include: { employee, loanType: { select: { name: true } } }, orderBy: { createdAt: 'asc' },
      });
      return rows.map((r) => toRow(r.id, r.employee, { detail: `${r.loanType.name} · ${inr(r.principal)}`, reason: r.remarks, requestedAt: iso(r.createdAt) }));
    }
    case 'COMP_OFF': {
      const { manager } = await managerStages(companyId, 'COMP_OFF');
      if (manager.length === 0) return [];
      const rows = await prisma.compOffRequest.findMany({
        where: { status: 'pending', approvalStage: { in: manager }, employee: notMine }, include: { employee }, orderBy: { createdAt: 'asc' },
      });
      return rows.map((r) => toRow(r.id, r.employee, { detail: `Worked on ${day(r.workedDate)}`, fromDate: day(r.requestedDate), reason: r.reason, requestedAt: iso(r.createdAt) }));
    }
    case 'OT_CONVERSION': {
      const { manager } = await managerStages(companyId, 'OT_CONVERSION');
      if (manager.length === 0) return [];
      const rows = await prisma.otConversionRequest.findMany({
        where: { status: 'pending', approvalStage: { in: manager }, employee: notMine }, include: { employee }, orderBy: { createdAt: 'asc' },
      });
      return rows.map((r) => toRow(r.id, r.employee, {
        detail: r.direction === 'COMPOFF_TO_OT' ? 'Comp-off to OT' : 'OT to comp-off', fromDate: day(r.workedDate), reason: r.reason, requestedAt: iso(r.createdAt),
      }));
    }
    case 'LOM': {
      const { manager } = await managerStages(companyId, 'LOM');
      if (manager.length === 0) return [];
      const rows = await prisma.dailyAttendance.findMany({
        where: {
          lomApprovalStatus: 'pending', lomApprovalStage: { in: manager }, employee: { ...notMine, isActive: true },
          AND: [{ OR: [{ lateMinutes: { gt: 0 } }, { earlyOutMinutes: { gt: 0 } }] }],
        },
        select: { id: true, date: true, lateMinutes: true, earlyOutMinutes: true, employee },
        orderBy: { date: 'asc' },
      });
      return rows.map((r) => toRow(r.id, r.employee, { detail: `Late ${r.lateMinutes} min · Early out ${r.earlyOutMinutes} min`, fromDate: day(r.date) }));
    }
    case 'TRAINING_NOMINATION':
    case 'TRAINING':
    case 'TRAINING_EXTERNAL':
      return waitingTraining(companyId, flow, caller, opts);
  }
}

const keepOwn = (r: WaitingRow, caller: WaitingCaller, opts: WaitingOptions) =>
  Boolean(opts.includeOwn) || caller.employeeId == null || r.managerId !== caller.employeeId;

/**
 * OT: the overtime / comp-off days queued from attendance, plus OT claims employees
 * raised themselves. The claims appear in no "Pending My Approval" queue on the OT
 * page, so the admin's own team is kept for those.
 */
async function waitingOvertime(companyId: number, notMine: Prisma.EmployeeWhereInput, inCompany: Prisma.EmployeeWhereInput): Promise<WaitingRow[]> {
  // OT days and claims follow Masters > Approval Chain only; with no flow set they wait for nobody.
  const flow = await alignWaitingOt(companyId);
  await alignWaitingOtClaims(companyId);
  const flowSet = flow.length > 0;
  const { other } = await managerStages(companyId, 'OT');
  const [days, claims, plan] = await Promise.all([
    prisma.dailyAttendance.findMany({
      where: {
        otApprovalStatus: 'pending_manager', employee: notMine,
        ...(other.length ? { OR: [{ otApprovalStage: null }, { otApprovalStage: { notIn: other } }] } : {}),
      },
      select: {
        id: true, date: true, employeeId: true, otMinutesCalculated: true, isWeeklyOffWorked: true, isHolidayWorked: true, otApprovalStage: true, outSourceRef: true,
        inTime: true, outTime: true, workingMinutes: true,
        shiftMaster: { select: { endTime: true } }, employee: { select: EMPLOYEE_SELECT },
      },
      orderBy: { date: 'asc' },
    }),
    prisma.oTRequest.findMany({ where: { status: 'pending_manager', employee: inCompany }, include: { employee: { select: EMPLOYEE_SELECT } }, orderBy: { appliedAt: 'asc' } }),
    loadOtPlanLite(),
  ]);
  // Same rule as the OT queues: a day is listed when it pays OT, or is a comp-off day of someone not eligible for OT.
  const ids = [...new Set(days.map((d) => d.employeeId))];
  const jobs = ids.length
    ? await prisma.jobInfo.findMany({ where: { employeeId: { in: ids }, effectiveTo: null }, select: { employeeId: true, overtimeAllowed: true } })
    : [];
  const eligible = new Set(jobs.filter((j) => j.overtimeAllowed).map((j) => j.employeeId));

  const out: WaitingRow[] = [];
  const listed = (flowSet ? days : [])
    .map((d) => {
      const { payable, max } = otPayLimits(d.otMinutesCalculated, plan, d.shiftMaster?.endTime, d.outSourceRef);
      const compOffOnly = !eligible.has(d.employeeId) && (d.isWeeklyOffWorked || d.isHolidayWorked);
      return { ...d, otPayableMinutes: payable, otMaxPayMinutes: max, compOffOnly };
    })
    .filter((d) => d.otPayableMinutes > 0 || d.compOffOnly);
  // Every approver may change the hours now, so every row carries its boxes.
  for (const d of await withOtEdits(listed, companyId)) {
    const shiftEnd = /^(\d{1,2})[:.](\d{2})/.exec(d.shiftMaster?.endTime ?? '');
    out.push(toRow(d.id, d.employee, {
      detail: d.compOffOnly ? 'Comp-Off day' : `OT Pay ${hm(d.payMinutesNow)}`,
      fromDate: day(d.date),
      edit: {
        edits: d.edits,
        otFrom: d.compOffOnly ? iso(d.inTime) : shiftEnd ? `${day(d.date)}T${shiftEnd[1].padStart(2, '0')}:${shiftEnd[2]}:00.000Z` : null,
        otFromNote: d.compOffOnly ? 'punch in' : 'shift end',
        otTo: iso(d.outTime),
        totalWorkedMinutes: d.compOffOnly ? (d.workingMinutes ?? 0) : d.otMinutesCalculated,
        payMinutes: d.payMinutesNow,
        maxPayMinutes: d.otMaxPayMinutes,
        compOffOnly: d.compOffOnly,
        creditDays: d.creditDaysNow,
        policyCreditDays: d.policyCreditDays,
      },
    }));
  }
  for (const c of await withOtClaimEdits(flowSet ? claims : [])) {
    out.push(toRow(c.id, c.employee, {
      key: `request-${c.id}`, detail: `OT claim ${hm(c.requestedMinutes)}`, fromDate: day(c.date), reason: c.reason, requestedAt: iso(c.appliedAt),
      edit: { edits: c.edits, totalWorkedMinutes: c.requestedMinutes, payMinutes: c.payMinutesNow, maxPayMinutes: c.requestedMinutes, otFromNote: 'claimed' },
    }));
  }
  return out;
}

/**
 * Transfer / Promotion / Designation Change run on the platform workflow engine:
 * the approvers of the current level are fixed in its slots, so the names come
 * from there (not from today's reporting line).
 */
async function waitingLifecycle(companyId: number, requestTypeCode: string, caller: WaitingCaller, opts: WaitingOptions): Promise<WaitingRow[]> {
  const requests = await prisma.workflowRequest.findMany({
    where: { companyId, requestTypeCode, currentStatus: WF_STATUS.PendingApproval },
    orderBy: { submittedAt: 'asc' },
  });
  if (requests.length === 0) return [];
  const slots = await prisma.workflowSlot.findMany({
    where: { requestId: { in: requests.map((r) => r.id) }, status: { in: [SLOT_STATUS.Pending, SLOT_STATUS.Vacant] } },
    select: { requestId: true, levelNo: true, approverRef: true, resolvedEmpId: true, status: true },
  });
  // What the page already lists for the caller (their own slots, and any delegated to them).
  const mine = new Set(
    opts.includeOwn
      ? []
      : (await inbox(companyId, { userId: caller.userId, employeeId: caller.employeeId, source: 'user' }, { requestTypeCode, limit: 200 })).data.map((r) => r.id)
  );

  const waiting = requests.flatMap((r) => {
    if (mine.has(r.id)) return [];
    const atLevel = slots.filter((s) => s.requestId === r.id && s.levelNo === r.currentLevel && isReportingManagerRef(s.approverRef));
    return atLevel.length ? [{ r, slots: atLevel }] : [];
  });
  const people = await employeesById(companyId, waiting.flatMap((w) => [w.r.subjectEmpId ?? w.r.requesterEmpId, ...w.slots.map((s) => s.resolvedEmpId)]));
  const managers = await managersById(companyId, waiting.flatMap((w) => w.slots.map((s) => s.resolvedEmpId)));

  return waiting.map(({ r, slots: level }) => {
    const named = level.flatMap((s) => (s.resolvedEmpId != null && managers.has(s.resolvedEmpId) ? [managers.get(s.resolvedEmpId)!] : []));
    let effectiveFrom: string | null = null;
    try {
      const value = (JSON.parse(r.payloadJson ?? '{}') as { effectiveFrom?: unknown }).effectiveFrom;
      if (typeof value === 'string') effectiveFrom = value.slice(0, 10);
    } catch {
      // a malformed payload only loses the date
    }
    return {
      ...toRow(r.id, people.get(r.subjectEmpId ?? r.requesterEmpId), {
        detail: `${r.requestNo} · ${r.title}`, fromDate: effectiveFrom, requestedAt: iso(r.submittedAt),
      }),
      managerId: named[0]?.id ?? null,
      managerName: named.length ? named.map(fullName).join(', ') : null,
      managerInactive: named.length > 0 && named.every((m) => !m.isActive || m.deletedAt != null),
      // The engine refuses a request the caller raised, and a level whose slots were never filled.
      canAct:
        level.some((s) => s.status === SLOT_STATUS.Pending) &&
        r.requesterUserId !== caller.userId &&
        (caller.employeeId == null || r.requesterEmpId !== caller.employeeId),
    };
  });
}

async function managersById(companyId: number, ids: (number | null)[]) {
  const wanted = [...new Set(ids.filter((x): x is number => x != null))];
  const rows = wanted.length
    ? await prisma.employee.findMany({ where: { id: { in: wanted }, companyId }, select: { id: true, firstName: true, lastName: true, isActive: true, deletedAt: true } })
    : [];
  return new Map(rows.map((m) => [m.id, m]));
}

/** Learning: a Reporting Manager stage exists only when one is set on Masters > Approval Chain. */
async function waitingTraining(
  companyId: number,
  flow: 'TRAINING_NOMINATION' | 'TRAINING' | 'TRAINING_EXTERNAL',
  caller: WaitingCaller,
  opts: WaitingOptions
): Promise<WaitingRow[]> {
  const { manager, first } = await managerStages(companyId, flow);
  if (manager.length === 0) return [];
  // Stage 0 = not moved yet, i.e. at the chain's first stage.
  const stages = first != null && manager.includes(first) ? [...manager, 0] : manager;
  const at = { companyId, deletedAt: null, currentStageOrder: { in: stages } };

  let items: { id: number; employeeId: number | null; parts: RowParts }[];
  if (flow === 'TRAINING_NOMINATION') {
    const rows = await prisma.trainingNomination.findMany({ where: { ...at, status: { in: ['PENDING', 'NOMINATED'] } }, orderBy: { createdAt: 'asc' } });
    items = rows.map((r) => ({ id: r.id, employeeId: r.employeeId, parts: { reason: r.reason, requestedAt: iso(r.createdAt) } }));
  } else if (flow === 'TRAINING') {
    const rows = await prisma.trainingNeedRequest.findMany({ where: { ...at, status: { in: ['SUBMITTED', 'PENDING'] } }, orderBy: { createdAt: 'asc' } });
    items = rows.map((r) => ({ id: r.id, employeeId: r.employeeId, parts: { reason: r.reason, requestedAt: iso(r.createdAt) } }));
  } else {
    const rows = await prisma.externalTraining.findMany({ where: { ...at, status: { in: ['SUBMITTED', 'UNDER_REVIEW'] } }, orderBy: { createdAt: 'asc' } });
    // The approval step acts for the first nominated employee's manager.
    items = rows.map((r) => ({ id: r.id, employeeId: firstEmployeeId(r.employeeIds), parts: { detail: r.title, fromDate: day(r.startDate), requestedAt: iso(r.createdAt) } }));
  }
  const people = await employeesById(companyId, items.map((i) => i.employeeId));
  return items
    .map((i) => toRow(i.id, i.employeeId != null ? people.get(i.employeeId) : null, i.parts))
    .filter((r) => keepOwn(r, caller, opts));
}

function firstEmployeeId(raw: string | null): number | null {
  try {
    const v = JSON.parse(raw ?? '[]')[0];
    return typeof v === 'number' ? v : null;
  } catch {
    return null;
  }
}
