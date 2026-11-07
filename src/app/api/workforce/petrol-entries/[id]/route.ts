/**
 * PUT /api/workforce/petrol-entries/[id]
 *   Body: { action: 'APPROVED' | 'REJECTED', approvedAmount?, rejectionReason? }
 *   HR decision on one petrol-expense entry. Approving writes the payable
 *   amount into approvedAmount — the figure payroll sums for the PETROL
 *   earning — so it defaults to the computed eligibleAmount but HR may
 *   adjust it. Rejection requires a reason and zeroes the payable amount.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { checkBenefitsAccess } from '@/lib/benefitRequests';
import { refuseSelfApproval } from '@/lib/selfApproval';

const actionSchema = z.object({
  action: z.enum(['APPROVED', 'REJECTED']),
  approvedAmount: z.coerce.number().min(0).optional(),
  rejectionReason: z.string().max(500).optional(),
});

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkBenefitsAccess(request, 'approve');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;

  const parsed = actionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const { action, approvedAmount, rejectionReason } = parsed.data;

  if (action === 'REJECTED' && !rejectionReason?.trim()) {
    return NextResponse.json({ error: 'A rejection reason is required' }, { status: 400 });
  }

  const entry = await prisma.petrolAllowanceEntry.findFirst({
    where: { id: parseInt(id), employee: { companyId: scope.companyId } },
  });
  if (!entry) return NextResponse.json({ error: 'Entry not found' }, { status: 404 });
  if (entry.status !== 'PENDING') {
    return NextResponse.json({ error: `Entry is already ${entry.status.toLowerCase()}` }, { status: 409 });
  }
  const selfErr = await refuseSelfApproval(request, entry.employeeId);
  if (selfErr) return selfErr;

  const updated = await prisma.petrolAllowanceEntry.update({
    where: { id: entry.id },
    data: {
      status: action,
      approvedAmount: action === 'APPROVED' ? (approvedAmount ?? entry.eligibleAmount) : 0,
      rejectionReason: action === 'REJECTED' ? rejectionReason!.trim() : null,
      managerActionByUserId: Number(request.headers.get('x-user-id')) || null,
      managerActionAt: new Date(),
    },
  });

  return NextResponse.json({
    id: updated.id,
    status: updated.status,
    approvedAmount: Number(updated.approvedAmount),
    rejectionReason: updated.rejectionReason,
  });
}
