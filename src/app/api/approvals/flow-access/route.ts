/**
 * GET /api/approvals/flow-access
 *   The approval pages and ESS pages the signed-in user must not see, from the
 *   Live / Hold settings and approvers on Masters > Approval Chain Configuration.
 *   The sidebar hides these; proxy.ts blocks them server-side.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getCompanyId } from '@/lib/companyScope';
import { callerFromHeaders, hiddenPathsFor } from '@/lib/approvalFlowAccess';

export async function GET(request: NextRequest) {
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const caller = callerFromHeaders(request.headers);
  if (!caller.userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const hidden = await hiddenPathsFor(scope.companyId, caller);
  return NextResponse.json({ hidden });
}
