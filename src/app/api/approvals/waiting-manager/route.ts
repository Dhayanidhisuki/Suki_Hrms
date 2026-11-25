/**
 * GET /api/approvals/waiting-manager?flow=LEAVE[&own=1]
 *
 * Admin only (Company Admin / super admin): the company's requests in one
 * approval flow that still wait for the employee's Reporting Manager, with that
 * manager's name — see src/lib/waitingManager.ts. Everyone else gets
 * 403 and the section stays hidden; no other list endpoint changes.
 *   own=1 — include requests waiting for the caller too (pages that already list
 *           every request and only need the manager's name).
 */

import { NextRequest, NextResponse } from 'next/server';
import { getCompanyId } from '@/lib/companyScope';
import { callerFromHeaders, isAdminCaller } from '@/lib/approvalFlowAccess';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { isWaitingFlow, listWaitingForManager } from '@/lib/waitingManager';

export async function GET(request: NextRequest) {
  const caller = callerFromHeaders(request.headers);
  if (!caller.userId) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  if (!isAdminCaller(caller)) return NextResponse.json({ error: 'Forbidden — admin only' }, { status: 403 });
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const flow = request.nextUrl.searchParams.get('flow');
  if (!isWaitingFlow(flow)) return NextResponse.json({ error: 'Unknown approval flow' }, { status: 400 });

  const data = await listWaitingForManager(
    scope.companyId,
    flow,
    { userId: caller.userId, employeeId: await resolveOwnEmployeeId(caller.userId) },
    { includeOwn: request.nextUrl.searchParams.get('own') === '1' }
  );
  return NextResponse.json({ data });
}
