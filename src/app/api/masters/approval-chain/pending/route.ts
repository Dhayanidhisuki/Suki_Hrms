/**
 * GET /api/masters/approval-chain/pending?module=OT
 *   The requests still waiting for a decision in one approval flow (newest
 *   first, up to 200) — the "N pending" list on Masters > Approval Chain.
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { APPROVAL_FLOW_CODES } from '@/lib/approvalFlows';
import { pendingCount, pendingItems, pendingTracked } from '@/lib/approvalFlowAccess';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'masters.definition.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const module = request.nextUrl.searchParams.get('module') ?? '';
  if (!APPROVAL_FLOW_CODES.has(module) || !pendingTracked(module)) {
    return NextResponse.json({ error: `Unknown approval flow: ${module}` }, { status: 400 });
  }
  const [total, data] = await Promise.all([pendingCount(scope.companyId, module), pendingItems(scope.companyId, module)]);
  return NextResponse.json({ total, data });
}
