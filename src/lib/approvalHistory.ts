/**
 * Shared builder behind /api/workforce/approval-history (HR-level, every
 * employee) and /api/workforce/my-approval-history (self-service, the
 * caller's own employeeId forced in) — same union, same shape, same
 * module/status/date filters; only who it's allowed to see differs, which
 * each route enforces itself before calling in.
 *
 * The union is built in application code rather than SQL because the five
 * models are near-identical but not identical: mispunch names its second
 * stage hrAction*, the others approvedBy/approvedAt, and each carries a
 * different descriptive field. Normalising here keeps one shape for the UI.
 */

import { prisma } from '@/lib/prisma';

export type ApprovalModule =
  | 'leave' | 'mispunch' | 'permission' | 'on-duty' | 'wfh' | 'ot'
  | 'promotion' | 'transfer' | 'designation-change' | 'document';
export const ALL_APPROVAL_MODULES: ApprovalModule[] = [
  'leave', 'mispunch', 'permission', 'on-duty', 'wfh', 'ot',
  'promotion', 'transfer', 'designation-change', 'document',
];

const MODULE_LABEL: Record<ApprovalModule, string> = {
  leave: 'Leave',
  mispunch: 'Mis-Punch',
  permission: 'Permission',
  'on-duty': 'On-Duty',
  wfh: 'WFH',
  ot: 'Overtime',
  promotion: 'Promotion',
  transfer: 'Transfer',
  'designation-change': 'Designation Change',
  document: 'Document Verification',
};

// Approvals › Document Verification: an employee's self-uploaded document is
// the "request", the single HR/Admin verdict its one stage.
const DOCUMENT_STATUS_TO_COMMON: Record<string, string> = {
  Uploaded: 'pending_hr',
  UnderVerification: 'pending_hr',
  Verified: 'approved',
  Rejected: 'rejected',
  ReuploadRequired: 'returned',
  Withdrawn: 'cancelled',
};
const COMMON_STATUS_TO_DOCUMENT: Record<string, string[]> = {};
for (const [docStatus, common] of Object.entries(DOCUMENT_STATUS_TO_COMMON)) {
  (COMMON_STATUS_TO_DOCUMENT[common] ??= []).push(docStatus);
}

// The Employees lifecycle modules run on the generic platform workflow
// engine (WorkflowRequest), not the fixed Manager→HR pair the other modules
// use — a request can have any number of levels. Its own terminal statuses
// map onto the workforce vocabulary just well enough to share one Status
// column and one set of filter chips.
const LIFECYCLE_REQUEST_TYPE: Record<string, string> = {
  promotion: 'EMP_PROMOTION',
  transfer: 'EMP_TRANSFER',
  'designation-change': 'EMP_DESIGNATION_CHANGE',
};
const LIFECYCLE_MODULES = Object.keys(LIFECYCLE_REQUEST_TYPE) as ApprovalModule[];
const WORKFLOW_STATUS_TO_COMMON: Record<string, string> = {
  Draft: 'draft',
  Submitted: 'pending_hr',
  PendingApproval: 'pending_hr',
  Approved: 'approved',
  Rejected: 'rejected',
  Returned: 'returned',
  Cancelled: 'cancelled',
};
const COMMON_STATUS_TO_WORKFLOW: Record<string, string[]> = {
  approved: ['Approved'],
  rejected: ['Rejected'],
  cancelled: ['Cancelled'],
  draft: ['Draft'],
  returned: ['Returned'],
  pending_hr: ['Submitted', 'PendingApproval'],
};

interface HistoryRow {
  module: ApprovalModule;
  moduleLabel: string;
  id: number;
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  detail: string;
  period: string;
  reason: string | null;
  status: string;
  appliedAt: Date;
  managerActionByUserId: number | null;
  managerActionAt: Date | null;
  managerRejectionReason: string | null;
  hrActionByUserId: number | null;
  hrActionAt: Date | null;
  hrRejectionReason: string | null;
}

const d = (x: Date | null | undefined) => (x ? new Date(x).toISOString().slice(0, 10) : '—');
const empOf = (e: { id: number; oldEmployeeCode: string | null; firstName: string; lastName: string | null }) => ({
  employeeId: e.id,
  employeeCode: e.oldEmployeeCode ?? '',
  employeeName: `${e.firstName} ${e.lastName ?? ''}`.trim(),
});

export interface ApprovalHistoryParams {
  companyId: number;
  modules?: ApprovalModule[];
  status?: string | null;
  /** Forced by the self-service route; taken from the query string on the HR route. */
  employeeId?: number | null;
  from?: string | null;
  to?: string | null;
  limit?: number;
}

export async function buildApprovalHistory(params: ApprovalHistoryParams) {
  const { companyId } = params;
  const modules = params.modules && params.modules.length > 0 ? params.modules : ALL_APPROVAL_MODULES;
  const status = params.status ?? null;
  const employeeId = params.employeeId ?? null;
  const from = params.from ?? null;
  const to = params.to ?? null;
  const limit = Math.min(params.limit ?? 200, 1000);

  const appliedAt =
    from || to
      ? { ...(from ? { gte: new Date(`${from}T00:00:00.000Z`) } : {}), ...(to ? { lte: new Date(`${to}T23:59:59.999Z`) } : {}) }
      : undefined;

  const where = {
    employee: { companyId, deletedAt: null },
    ...(status ? { status } : {}),
    ...(employeeId ? { employeeId } : {}),
    ...(appliedAt ? { appliedAt } : {}),
  };
  const employee = { select: { id: true, oldEmployeeCode: true, firstName: true, lastName: true } };
  const take = limit;
  const orderBy = { appliedAt: 'desc' } as const;

  const rows: HistoryRow[] = [];

  if (modules.includes('leave')) {
    const recs = await prisma.leaveApplication.findMany({
      where, take, orderBy,
      include: { employee, leaveMaster: { select: { name: true } } },
    });
    for (const r of recs) {
      rows.push({
        module: 'leave', moduleLabel: MODULE_LABEL.leave, id: r.id, ...empOf(r.employee),
        detail: `${r.leaveMaster?.name ?? 'Leave'} · ${Number(r.numberOfDays).toFixed(1)} day(s)`,
        period: `${d(r.fromDate)} → ${d(r.toDate)}`,
        reason: r.reason, status: r.status, appliedAt: r.appliedAt,
        managerActionByUserId: r.managerActionByUserId, managerActionAt: r.managerActionAt,
        managerRejectionReason: r.managerRejectionReason,
        hrActionByUserId: r.approvedByUserId, hrActionAt: r.approvedAt,
        hrRejectionReason: r.rejectionReason,
      });
    }
  }

  if (modules.includes('mispunch')) {
    const recs = await prisma.mispunchCorrection.findMany({ where, take, orderBy, include: { employee } });
    for (const r of recs) {
      rows.push({
        module: 'mispunch', moduleLabel: MODULE_LABEL.mispunch, id: r.id, ...empOf(r.employee),
        detail: `In ${r.requestedInTime ? new Date(r.requestedInTime).toISOString().slice(11, 16) : '—'} · Out ${r.requestedOutTime ? new Date(r.requestedOutTime).toISOString().slice(11, 16) : '—'}`,
        period: d(r.date),
        reason: r.reason, status: r.status, appliedAt: r.appliedAt,
        managerActionByUserId: r.managerActionByUserId, managerActionAt: r.managerActionAt,
        managerRejectionReason: r.managerRejectionReason,
        // Mispunch is the one model that names its second stage hrAction*.
        hrActionByUserId: r.hrActionByUserId, hrActionAt: r.hrActionAt,
        hrRejectionReason: r.hrRejectionReason,
      });
    }
  }

  if (modules.includes('permission')) {
    const recs = await prisma.permissionRequest.findMany({ where, take, orderBy, include: { employee } });
    for (const r of recs) {
      rows.push({
        module: 'permission', moduleLabel: MODULE_LABEL.permission, id: r.id, ...empOf(r.employee),
        detail: `${Number(r.hours).toFixed(2)} hour(s)`,
        period: d(r.date),
        reason: r.reason, status: r.status, appliedAt: r.appliedAt,
        managerActionByUserId: r.managerActionByUserId, managerActionAt: r.managerActionAt,
        managerRejectionReason: r.managerRejectionReason,
        hrActionByUserId: r.approvedByUserId, hrActionAt: r.approvedAt,
        hrRejectionReason: r.rejectionReason,
      });
    }
  }

  if (modules.includes('on-duty')) {
    const recs = await prisma.onDutyRequest.findMany({ where, take, orderBy, include: { employee } });
    for (const r of recs) {
      rows.push({
        module: 'on-duty', moduleLabel: MODULE_LABEL['on-duty'], id: r.id, ...empOf(r.employee),
        detail: `${r.location} · ${r.purpose}`,
        period: `${d(r.fromDate)} → ${d(r.toDate)}`,
        // On-Duty carries remarks rather than a reason field.
        reason: r.remarks, status: r.status, appliedAt: r.appliedAt,
        managerActionByUserId: r.managerActionByUserId, managerActionAt: r.managerActionAt,
        managerRejectionReason: r.managerRejectionReason,
        hrActionByUserId: r.approvedByUserId, hrActionAt: r.approvedAt,
        hrRejectionReason: r.rejectionReason,
      });
    }
  }

  if (modules.includes('ot')) {
    const recs = await prisma.oTRequest.findMany({ where, take, orderBy, include: { employee } });
    for (const r of recs) {
      rows.push({
        module: 'ot', moduleLabel: MODULE_LABEL.ot, id: r.id, ...empOf(r.employee),
        detail: `${r.requestedMinutes} min`,
        period: d(r.date),
        reason: r.reason, status: r.status, appliedAt: r.appliedAt,
        managerActionByUserId: r.managerActionByUserId, managerActionAt: r.managerActionAt,
        managerRejectionReason: r.managerRejectionReason,
        hrActionByUserId: r.hrActionByUserId, hrActionAt: r.hrActionAt,
        hrRejectionReason: r.hrRejectionReason,
      });
    }
  }

  if (modules.includes('wfh')) {
    const recs = await prisma.wfhRequest.findMany({ where, take, orderBy, include: { employee } });
    for (const r of recs) {
      rows.push({
        module: 'wfh', moduleLabel: MODULE_LABEL.wfh, id: r.id, ...empOf(r.employee),
        detail: 'Work from home',
        period: `${d(r.fromDate)} → ${d(r.toDate)}`,
        reason: r.reason, status: r.status, appliedAt: r.appliedAt,
        managerActionByUserId: r.managerActionByUserId, managerActionAt: r.managerActionAt,
        managerRejectionReason: r.managerRejectionReason,
        hrActionByUserId: r.approvedByUserId, hrActionAt: r.approvedAt,
        hrRejectionReason: r.rejectionReason,
      });
    }
  }

  const lifecycleModules = modules.filter((m): m is 'promotion' | 'transfer' | 'designation-change' =>
    LIFECYCLE_MODULES.includes(m));
  if (lifecycleModules.length > 0) {
    const workflowStatuses = status ? COMMON_STATUS_TO_WORKFLOW[status] ?? [] : undefined;
    // status filter maps onto nothing the workflow engine has (e.g. an
    // unrecognised value) — skip this source entirely rather than returning
    // everything, which would ignore the filter the reader asked for.
    if (!status || (workflowStatuses && workflowStatuses.length > 0)) {
      const createdAt =
        from || to
          ? { ...(from ? { gte: new Date(`${from}T00:00:00.000Z`) } : {}), ...(to ? { lte: new Date(`${to}T23:59:59.999Z`) } : {}) }
          : undefined;
      const wfRows = await prisma.workflowRequest.findMany({
        where: {
          companyId,
          requestTypeCode: { in: lifecycleModules.map((m) => LIFECYCLE_REQUEST_TYPE[m]) },
          ...(workflowStatuses ? { currentStatus: { in: workflowStatuses } } : {}),
          ...(employeeId ? { subjectEmpId: employeeId } : {}),
          ...(createdAt ? { createdAt } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: limit,
      });
      if (wfRows.length > 0) {
        const subjectIds = [...new Set(wfRows.map((r) => r.subjectEmpId).filter((x): x is number => x != null))];
        const subjects = subjectIds.length
          ? await prisma.employee.findMany({ where: { id: { in: subjectIds }, companyId }, select: { id: true, oldEmployeeCode: true, firstName: true, lastName: true } })
          : [];
        const subjectById = new Map(subjects.map((e) => [e.id, e]));
        const moduleByTypeCode = Object.fromEntries(lifecycleModules.map((m) => [LIFECYCLE_REQUEST_TYPE[m], m]));

        // Who made the final decision, per request — the engine logs it as an
        // action (Approve/Reject/Return/Cancel), not a column on the row
        // itself, since a request can pass through any number of levels.
        const requestIds = wfRows.map((r) => r.id);
        const actions = await prisma.workflowAction.findMany({
          where: { requestId: { in: requestIds }, verb: { in: ['Complete', 'Reject', 'Return', 'Cancel'] } },
          orderBy: { createdAt: 'desc' },
        });
        const lastActionByRequest = new Map<number, (typeof actions)[number]>();
        for (const a of actions) if (!lastActionByRequest.has(a.requestId)) lastActionByRequest.set(a.requestId, a);

        for (const r of wfRows) {
          const subject = r.subjectEmpId != null ? subjectById.get(r.subjectEmpId) : null;
          const commonStatus = WORKFLOW_STATUS_TO_COMMON[r.currentStatus] ?? r.currentStatus.toLowerCase();
          const lastAction = lastActionByRequest.get(r.id);
          const rowModule = moduleByTypeCode[r.requestTypeCode] ?? 'promotion';
          rows.push({
            module: rowModule, moduleLabel: MODULE_LABEL[rowModule], id: r.id,
            employeeId: r.subjectEmpId ?? 0,
            employeeCode: subject?.oldEmployeeCode ?? '',
            employeeName: subject ? `${subject.firstName} ${subject.lastName ?? ''}`.trim() : '—',
            detail: r.title,
            period: r.requestNo,
            reason: r.decisionRemark,
            status: commonStatus,
            appliedAt: r.createdAt,
            // No Manager/HR split for an N-level request — the single
            // decision (whoever acted last) is shown under the HR-stage
            // column so it still lands somewhere in the shared layout.
            managerActionByUserId: null, managerActionAt: null, managerRejectionReason: null,
            hrActionByUserId: lastAction?.actorUserId ?? null,
            hrActionAt: lastAction?.createdAt ?? r.decidedAt,
            hrRejectionReason: commonStatus === 'rejected' ? r.decisionRemark : null,
          });
        }
      }
    }
  }

  if (modules.includes('document')) {
    const docStatuses = status ? COMMON_STATUS_TO_DOCUMENT[status] ?? [] : Object.keys(DOCUMENT_STATUS_TO_COMMON);
    if (docStatuses.length > 0) {
      const uploadedAt =
        from || to
          ? { ...(from ? { gte: new Date(`${from}T00:00:00.000Z`) } : {}), ...(to ? { lte: new Date(`${to}T23:59:59.999Z`) } : {}) }
          : undefined;
      const docs = await prisma.platformDocument.findMany({
        where: {
          companyId,
          deletedAt: null,
          ownerEntityType: 'EMPLOYEE',
          uploadedByUserId: { not: null },
          verificationStatus: { in: docStatuses },
          ...(employeeId ? { ownerEntityId: employeeId } : {}),
          ...(uploadedAt ? { uploadedAt } : {}),
        },
        orderBy: { uploadedAt: 'desc' },
        take: limit,
      });
      if (docs.length > 0) {
        const owners = await prisma.employee.findMany({
          where: { companyId, deletedAt: null, id: { in: [...new Set(docs.map((r) => r.ownerEntityId))] } },
          select: { id: true, userId: true, oldEmployeeCode: true, firstName: true, lastName: true },
        });
        const ownerById = new Map(owners.map((e) => [e.id, e]));
        const types = await prisma.platformDocumentType.findMany({
          where: { companyId, id: { in: [...new Set(docs.map((r) => r.documentTypeId))] } },
          select: { id: true, name: true },
        });
        const typeName = new Map(types.map((t) => [t.id, t.name]));
        for (const r of docs) {
          const owner = ownerById.get(r.ownerEntityId);
          // Only what the employee uploaded themselves — the same rule as the queue page.
          if (!owner || owner.userId == null || owner.userId !== r.uploadedByUserId) continue;
          const commonStatus = DOCUMENT_STATUS_TO_COMMON[r.verificationStatus];
          const decided = commonStatus !== 'pending_hr' && commonStatus !== 'cancelled';
          rows.push({
            module: 'document', moduleLabel: MODULE_LABEL.document, id: r.id, ...empOf(owner),
            detail: typeName.get(r.documentTypeId) ?? 'Document',
            period: r.documentRef,
            reason: r.verificationRemark,
            status: commonStatus,
            appliedAt: r.uploadedAt,
            managerActionByUserId: null, managerActionAt: null, managerRejectionReason: null,
            hrActionByUserId: decided ? r.verifiedByUserId : null,
            hrActionAt: decided ? r.verifiedAt : null,
            hrRejectionReason: commonStatus === 'rejected' || commonStatus === 'returned' ? r.verificationRemark : null,
          });
        }
      }
    }
  }

  // Each module was taken separately, so sort and trim the merged set — the
  // newest `limit` overall, not the newest `limit` of each.
  rows.sort((a, b) => new Date(b.appliedAt).getTime() - new Date(a.appliedAt).getTime());
  const page = rows.slice(0, limit);

  // Resolve every actor in one query rather than per row.
  const userIds = [...new Set(page.flatMap((r) => [r.managerActionByUserId, r.hrActionByUserId]).filter((x): x is number => x != null))];
  const users = userIds.length
    ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, email: true } })
    : [];
  const emailById = new Map(users.map((u) => [u.id, u.email]));
  const empByUserId = new Map(
    (await prisma.employee.findMany({
      where: { userId: { in: userIds.length ? userIds : [-1] }, deletedAt: null },
      select: { userId: true, oldEmployeeCode: true, firstName: true, lastName: true },
    })).map((e) => [e.userId!, e.oldEmployeeCode ? `${e.oldEmployeeCode} — ${e.firstName} ${e.lastName ?? ''}`.trim() : `${e.firstName} ${e.lastName ?? ''}`.trim()])
  );
  const actor = (id: number | null) => (id == null ? null : empByUserId.get(id) ?? emailById.get(id) ?? `User #${id}`);

  return {
    data: page.map((r) => ({
      ...r,
      managerActionBy: actor(r.managerActionByUserId),
      hrActionBy: actor(r.hrActionByUserId),
    })),
    total: rows.length,
    truncated: rows.length > limit,
    modules,
  };
}
