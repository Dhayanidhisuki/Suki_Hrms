/**
 * No self-approval (security audit 2026-11-07, A4): whoever approves, rejects
 * or decides a request must not be the employee it belongs to — not even an
 * HR user or company admin who holds the approve permission.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from './prisma';

/** True when `employeeId` is the signed-in user's own employee record. */
export async function isCallersOwnEmployee(request: NextRequest, employeeId: number | null | undefined): Promise<boolean> {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId || !employeeId) return false;
  const emp = await prisma.employee.findUnique({ where: { id: employeeId }, select: { userId: true } });
  return emp?.userId === userId;
}

export const SELF_APPROVAL_MESSAGE = 'You cannot approve or reject your own request — another approver has to act on it.';

/** 403 response when the caller is acting on their own request, else null. */
export async function refuseSelfApproval(request: NextRequest, employeeId: number | null | undefined): Promise<NextResponse | null> {
  if (await isCallersOwnEmployee(request, employeeId)) {
    return NextResponse.json(
      { error: SELF_APPROVAL_MESSAGE },
      { status: 403 }
    );
  }
  return null;
}
