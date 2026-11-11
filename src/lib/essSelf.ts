/** The signed-in user's own employee record, for ESS routes that act on "me". */

import { NextRequest, NextResponse } from 'next/server';
import { getCompanyId } from './companyScope';
import { resolveOwnEmployeeId } from './reportingManager';

export async function ownEmployee(request: NextRequest): Promise<{ employeeId: number; companyId: number; userId: number } | { error: NextResponse }> {
  const userId = Number(request.headers.get('x-user-id'));
  const scope = getCompanyId(request);
  if ('error' in scope) return { error: scope.error };
  const employeeId = userId ? await resolveOwnEmployeeId(userId) : null;
  if (!employeeId) return { error: NextResponse.json({ error: 'No linked employee record' }, { status: 403 }) };
  return { employeeId, companyId: scope.companyId, userId };
}
