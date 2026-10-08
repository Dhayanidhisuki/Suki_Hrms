/**
 * GET /api/workforce/approval-history
 *   One consolidated audit trail of every employee request that goes through
 *   the two-stage Manager → HR chain, across all modules, with both stages'
 *   actor and timestamp on each row.
 *
 *   Query: module=leave|mispunch|permission|on-duty|wfh (repeatable, default
 *   all) · status=... · employeeId=... · from=YYYY-MM-DD · to=YYYY-MM-DD
 *   (on appliedAt) · limit (default 200, max 1000).
 *
 *   HR-level: gated on workforce.leave.view, the same grant the HR-side
 *   queues require. This deliberately spans every employee, so it is NOT a
 *   self-service surface — an employee's own trail is
 *   /api/workforce/my-approval-history instead. Both share their row-
 *   building logic via src/lib/approvalHistory.ts.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getCompanyId } from '@/lib/companyScope';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { ALL_APPROVAL_MODULES, buildApprovalHistory, type ApprovalModule } from '@/lib/approvalHistory';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.leave.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const sp = request.nextUrl.searchParams;
  const requested = sp.getAll('module').filter((m): m is ApprovalModule => ALL_APPROVAL_MODULES.includes(m as ApprovalModule));

  const result = await buildApprovalHistory({
    companyId: scope.companyId,
    modules: requested,
    status: sp.get('status'),
    employeeId: Number(sp.get('employeeId')) || null,
    from: sp.get('from'),
    to: sp.get('to'),
    limit: Number(sp.get('limit')) || undefined,
  });

  return NextResponse.json(result);
}
