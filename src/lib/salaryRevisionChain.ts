/**
 * Where a submitted salary revision starts. Lifecycle:
 *   DRAFT → PENDING_MANAGER → PENDING_HR → APPROVED   (REJECTED / HOLD / CANCELLED on the way)
 * With approvers set on Masters > Approval Chain (module SALARY_REVISION) the
 * request records its stage and follows them; otherwise Reporting Manager → HR.
 */

import { chainStart, type PendingStatus } from './approvalChainEngine';

export const REVISION_PENDING_STATUSES = ['PENDING_MANAGER', 'PENDING_HR'];

export const revisionStatusFor = (s: PendingStatus) => (s === 'pending_hr' ? 'PENDING_HR' : 'PENDING_MANAGER');

export async function revisionSubmitState(companyId: number, employeeId: number) {
  const start = await chainStart(companyId, 'SALARY_REVISION', employeeId);
  return start
    ? { status: revisionStatusFor(start.status), approvalStage: start.stage }
    : { status: 'PENDING_MANAGER', approvalStage: null };
}
