/**
 * POST /api/payroll/leave-encashment/requests/[id]/decide
 *   HR decision on an employee's LeaveEncashmentRequest:
 *     { action: 'approve', daysApproved? }  — SUBMITTED → APPROVED, sets
 *                                           daysApproved + finalAmount
 *                                           (estimated × approved/requested)
 *     { action: 'queue' }                   — APPROVED → QUEUED_FOR_PAYROLL
 *     { action: 'reject', reason }          — SUBMITTED/APPROVED → REJECTED
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { refuseSelfApproval } from '@/lib/selfApproval';
import { prisma } from '@/lib/prisma';
import { z } from 'zod';
import { reserveEncashDays } from '@/lib/leaveEncashRequests';
import { LAPSE_PAY_PREFIX } from '@/lib/leaveAccrual';

const bodySchema = z.object({
  action: z.enum(['approve', 'queue', 'reject']),
  daysApproved: z.coerce.number().min(0).max(365).optional(),
  reason: z.string().trim().min(10).max(500).optional(),
});

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.manage');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { id } = await params;
  const requestId = parseInt(id);
  if (!requestId) return NextResponse.json({ error: 'Invalid id' }, { status: 400 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  const { action, daysApproved, reason } = parsed.data;

  const row = await prisma.leaveEncashmentRequest.findFirst({ where: { id: requestId, companyId: scope.companyId } });
  if (!row) return NextResponse.json({ error: 'Request not found' }, { status: 404 });
  // Security audit 2026-11-07 (A4): no self-approval.
  const selfErr = await refuseSelfApproval(request, row.employeeId);
  if (selfErr) return selfErr;

  const userId = Number(request.headers.get('x-user-id')) || null;
  const now = new Date();

  switch (action) {
    case 'approve': {
      if (row.status !== 'SUBMITTED') return NextResponse.json({ error: `Request is ${row.status} — only SUBMITTED requests can be approved` }, { status: 409 });
      const approved = daysApproved ?? Number(row.daysRequested);
      if (approved > Number(row.daysRequested)) {
        return NextResponse.json({ error: 'daysApproved cannot exceed daysRequested' }, { status: 400 });
      }
      const finalAmount =
        row.estimatedAmount !== null
          ? Number(((Number(row.estimatedAmount) * approved) / Number(row.daysRequested)).toFixed(2))
          : null;
      // Reserve the days now, so they can't also be taken as leave before payroll pays them.
      if (!row.leaveYear.startsWith(LAPSE_PAY_PREFIX) && !(await reserveEncashDays(row.employeeId, row.leaveMasterId, approved))) {
        return NextResponse.json({ error: `The employee no longer has ${approved} day(s) of this leave left to encash.` }, { status: 409 });
      }
      const updated = await prisma.leaveEncashmentRequest.update({
        where: { id: row.id },
        data: { status: 'APPROVED', daysApproved: approved, finalAmount, decidedAt: now, decidedByUserId: userId },
      });
      return NextResponse.json(updated);
    }
    case 'queue': {
      if (row.status !== 'APPROVED') return NextResponse.json({ error: `Request is ${row.status} — only APPROVED requests can be queued` }, { status: 409 });
      const updated = await prisma.leaveEncashmentRequest.update({
        where: { id: row.id },
        data: { status: 'QUEUED_FOR_PAYROLL' },
      });
      return NextResponse.json(updated);
    }
    case 'reject': {
      if (row.status !== 'SUBMITTED' && row.status !== 'APPROVED') {
        return NextResponse.json({ error: `Request is ${row.status} — cannot be rejected` }, { status: 409 });
      }
      if (!reason) return NextResponse.json({ error: 'Rejection reason is required (min 10 characters)' }, { status: 400 });
      // An approved request had its days reserved — give them back.
      if (row.status === 'APPROVED' && !row.leaveYear.startsWith(LAPSE_PAY_PREFIX)) {
        await reserveEncashDays(row.employeeId, row.leaveMasterId, -Number(row.daysApproved ?? row.daysRequested));
      }
      const updated = await prisma.leaveEncashmentRequest.update({
        where: { id: row.id },
        data: { status: 'REJECTED', remark: reason, decidedAt: now, decidedByUserId: userId },
      });
      return NextResponse.json(updated);
    }
  }
}
