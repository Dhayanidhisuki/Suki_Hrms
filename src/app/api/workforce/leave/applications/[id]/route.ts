/**
 * PATCH /api/workforce/leave/applications/[id]
 *
 * HR edits any leave record of the company — dates, type, half day, reason,
 * or outcome (approved / cancelled). Approved leave is reversed and
 * re-applied so balance, attendance and LOP follow the new values; the work
 * is in src/lib/leave/hrLeave.ts.
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { leaveApplicationEditSchema } from '@/lib/validations/workforce';
import { editLeaveApplication } from '@/lib/leave/hrLeave';

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkSpecificPermission(request, 'workforce.leave.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { id } = await params;
  const applicationId = parseInt(id);
  if (!Number.isInteger(applicationId)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 });

  const parsed = leaveApplicationEditSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const userId = Number(request.headers.get('x-user-id')) || null;
  const result = await editLeaveApplication(applicationId, scope.companyId, userId, parsed.data);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result.application);
}
