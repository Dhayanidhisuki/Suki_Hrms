/**
 * GET /api/approvals/pending-counts
 *
 * One cheap, parallel count per Approval Center queue, keyed by the sidebar
 * href from navigation.ts, plus a `total` across whichever the caller can
 * see. Powers the pending badges on the Approvals rail.
 *
 * Each queue counts the same "pending" bucket its own approval page fetches
 * (see that page's own GET call) — not a re-derivation of its RBAC-scoped
 * manager/HR split, since that differs queue to queue. A queue is included
 * only when the caller holds its view permission; a queue with no specific
 * permission code (several Recruitment/Visitor/Learning routes check login
 * only — a known gap, not introduced here) is counted for any authenticated
 * caller, matching how its own list route already behaves.
 *
 * Every count is independently try/caught: one queue's model being
 * unavailable (e.g. a company with a module switched off) must not blank
 * out every other badge.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { hasPermission } from '@/lib/rbac';
import { getActor } from '@/lib/recruitment/interview-rules';
import { listPendingApprovals } from '@/lib/recruitment/pending-approvals';
import { pendingVerificationCount } from '@/lib/platform/document/verificationQueue';
import { countNominationsAwaitingViewer } from '@/lib/learning/shared';

type CountFn = () => Promise<number>;

export async function GET(request: NextRequest) {
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;

  const roleId = Number(request.headers.get('x-role-id')) || null;
  const can = async (code: string | null) => {
    if (!code) return true; // no specific permission code guards this queue's own list route either
    if (!roleId) return false;
    const [module, ...rest] = code.split('.');
    const action = rest[rest.length - 1];
    const submodule = rest.slice(0, -1).join('.') || undefined;
    return hasPermission(roleId, { module, submodule, action });
  };

  const empWhere = { employee: { companyId, deletedAt: null } };

  const QUEUES: Array<{ href: string; permission: string | null; count: CountFn }> = [
    {
      href: '/approvals/workforce/leave',
      permission: 'workforce.leave.view',
      count: () => prisma.leaveApplication.count({ where: { ...empWhere, status: 'pending_hr' } }),
    },
    {
      href: '/approvals/workforce/leave-conflicts',
      permission: 'workforce.leave.approve',
      count: () =>
        prisma.dailyAttendance.count({
          where: { leaveConflictInTime: { not: null }, leaveConflictDecision: null, ...empWhere },
        }),
    },
    {
      href: '/approvals/workforce/mispunch',
      permission: 'workforce.mispunch.view',
      count: () => prisma.mispunchCorrection.count({ where: { ...empWhere, status: 'pending_hr' } }),
    },
    {
      href: '/approvals/workforce/on-duty',
      permission: 'workforce.on-duty.view',
      count: () => prisma.onDutyRequest.count({ where: { ...empWhere, status: 'pending_hr' } }),
    },
    {
      href: '/approvals/workforce/wfh',
      permission: 'workforce.wfh.view',
      count: () => prisma.wfhRequest.count({ where: { ...empWhere, status: 'pending_hr' } }),
    },
    {
      href: '/approvals/workforce/overtime',
      permission: 'workforce.ot.view',
      count: () => prisma.oTRequest.count({ where: { ...empWhere, status: 'pending_hr' } }),
    },
    {
      href: '/approvals/workforce/lom',
      permission: 'workforce.ot.approve',
      count: () => prisma.dailyAttendance.count({ where: { lomApprovalStatus: 'pending', ...empWhere } }),
    },
    {
      href: '/approvals/workforce/permission',
      permission: 'workforce.permission.view',
      count: () => prisma.permissionRequest.count({ where: { ...empWhere, status: 'pending_hr' } }),
    },

    {
      href: '/approvals/employees/promotion',
      permission: null,
      count: () =>
        prisma.workflowRequest.count({
          where: { companyId, requestTypeCode: 'EMP_PROMOTION', currentStatus: { in: ['Submitted', 'PendingApproval'] } },
        }),
    },
    {
      href: '/approvals/employees/transfer',
      permission: null,
      count: () =>
        prisma.workflowRequest.count({
          where: { companyId, requestTypeCode: 'EMP_TRANSFER', currentStatus: { in: ['Submitted', 'PendingApproval'] } },
        }),
    },
    {
      href: '/approvals/employees/designation-change',
      permission: null,
      count: () =>
        prisma.workflowRequest.count({
          where: { companyId, requestTypeCode: 'EMP_DESIGNATION_CHANGE', currentStatus: { in: ['Submitted', 'PendingApproval'] } },
        }),
    },

    {
      href: '/approvals/payroll/salary-processing',
      permission: 'payroll.processing.view',
      count: () => prisma.payrollRun.count({ where: { companyId, status: { in: ['CALCULATED', 'VALIDATED', 'SUBMITTED'] } } }),
    },
    {
      href: '/approvals/payroll/salary-revision',
      permission: 'payroll.revision.view',
      count: () => prisma.salaryRevisionRequest.count({ where: { companyId, status: { in: ['PENDING_MANAGER', 'PENDING_HR', 'PENDING_ADMIN', 'PENDING_APPROVER'] } } }),
    },
    {
      href: '/approvals/payroll/performance-incentive',
      permission: 'payroll.pms.approve',
      count: () => prisma.pmsIncentive.count({
        where: { status: 'pending_admin', employee: { companyId, deletedAt: null } },
      }),
    },
    {
      // Double Machine & Other Incentives submitted for approval.
      href: '/approvals/payroll/other-incentives',
      permission: 'payroll.dm.approve',
      count: () => prisma.doubleMachineIncentive.count({ where: { companyId, status: 'submitted', employee: { deletedAt: null } } }),
    },
    {
      // Multi-day petrol claims with at least one undecided day — the same
      // bucket /api/workforce/petrol-claims?status=PENDING lists.
      href: '/approvals/payroll/petrol-claims',
      permission: 'employee.view',
      count: () => prisma.petrolClaim.count({ where: { companyId, status: 'PENDING' } }),
    },
    {
      href: '/approvals/payroll/full-and-final',
      permission: 'payroll.processing.view',
      count: () => prisma.fnFSettlement.count({ where: { companyId, status: { in: ['pending_manager', 'submitted'] } } }),
    },

    // Recruitment's own list routes check login only, with no companyId
    // filter at all (candidates/postings/offers carry no company column —
    // a known cross-tenant gap, not something to fix as part of this badge).
    // These counts match that same unscoped query rather than inventing a
    // scope the underlying routes don't have.
    {
      href: '/approvals/recruitment/hiring',
      permission: null,
      // Same rule as the queue page: only requests this user can actually decide (not their own, not another approver's).
      count: async () => (await listPendingApprovals(await getActor(request), 'Requisition', companyId)).length,
    },
    {
      href: '/approvals/recruitment/interview-override',
      permission: null,
      count: async () => (await listPendingApprovals(await getActor(request), 'InterviewOverride', companyId)).length,
    },
    {
      href: '/approvals/recruitment/final-selection',
      permission: null,
      count: async () => (await listPendingApprovals(await getActor(request), 'Selection', companyId)).length,
    },
    {
      href: '/approvals/recruitment/offer',
      permission: null,
      count: () => prisma.offerLetter.count({ where: { status: 'Sent' } }),
    },
    {
      href: '/approvals/recruitment/joining',
      permission: null,
      count: () => prisma.candidateJoining.count({ where: { joiningStatus: 'Joining Approval' } }),
    },
    {
      href: '/approvals/recruitment/headcount',
      permission: null,
      count: () => prisma.headcountExtensionRequest.count({ where: { companyId, status: { in: ['pending_manager', 'pending_hr'] } } }),
    },

    {
      href: '/approvals/visitor/pass',
      permission: null,
      count: () => prisma.visitorGatePass.count({ where: { companyId, status: 'PENDING_APPROVAL' } }),
    },
    {
      href: '/approvals/learning/nominations',
      permission: null,
      // Only the nominations this viewer can act on at their current stage, not every pending one in the company.
      count: () => countNominationsAwaitingViewer(request, companyId),
    },
    {
      // Employee-uploaded documents awaiting verification — the same bucket the page's Pending tab lists.
      href: '/approvals/documents/verification',
      permission: 'platform.document.verify',
      count: () => pendingVerificationCount(companyId),
    },
  ];

  const entries = await Promise.all(
    QUEUES.map(async (q) => {
      try {
        if (!(await can(q.permission))) return [q.href, null] as const;
        return [q.href, await q.count()] as const;
      } catch {
        // Model unavailable for this company/build, or a transient error —
        // the badge is omitted for that one queue rather than failing the batch.
        return [q.href, null] as const;
      }
    })
  );

  const counts: Record<string, number> = {};
  let total = 0;
  for (const [href, n] of entries) {
    if (n == null) continue;
    counts[href] = n;
    total += n;
  }

  return NextResponse.json({ counts, total });
}
