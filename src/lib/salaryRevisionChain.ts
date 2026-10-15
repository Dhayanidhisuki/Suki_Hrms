/**
 * Where a submitted salary revision starts and which pending status each step
 * shows. Lifecycle:
 *   DRAFT → PENDING_MANAGER → PENDING_HR → APPROVED   (REJECTED / HOLD / CANCELLED on the way)
 * With approvers set on Masters > Approval Chain (module SALARY_REVISION) the
 * request records its stage and follows them; a Company Admin step reads
 * PENDING_ADMIN, any other role / named person PENDING_APPROVER. Without
 * approvers it is Reporting Manager → HR.
 */

import { prisma } from './prisma';
import { chainStart, loadChain } from './approvalChainEngine';

export const REVISION_PENDING_STATUSES = ['PENDING_MANAGER', 'PENDING_HR', 'PENDING_ADMIN', 'PENDING_APPROVER'];

/** The pending status for a chain stage of this company's Salary Revision flow. */
export async function revisionStatusForStage(companyId: number, stageOrder: number): Promise<string> {
  const stage = (await loadChain(companyId, 'SALARY_REVISION')).find((s) => s.stageOrder === stageOrder);
  if (!stage || stage.approverType === 'REPORTING_MANAGER') return 'PENDING_MANAGER';
  if (stage.approverType === 'HR') return 'PENDING_HR';
  if (stage.approverType === 'ROLE' && stage.approverRoleId != null) {
    const role = await prisma.role.findUnique({ where: { id: stage.approverRoleId }, select: { code: true } });
    if (role?.code === 'company-admin') return 'PENDING_ADMIN';
  }
  return 'PENDING_APPROVER';
}

export async function revisionSubmitState(companyId: number, employeeId: number) {
  const start = await chainStart(companyId, 'SALARY_REVISION', employeeId);
  return start
    ? { status: await revisionStatusForStage(companyId, start.stage), approvalStage: start.stage }
    : { status: 'PENDING_MANAGER', approvalStage: null };
}
