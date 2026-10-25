/**
 * GET /api/workforce/my-loans/types
 *   Active loan/advance types available for self-service application.
 *   Any authenticated employee may view this catalog.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { currentNetSalary, loanCap } from '@/lib/loanLimit';

export async function GET(request: NextRequest) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  }

  const types = await prisma.loanType.findMany({
    where: { isActive: true, deletedAt: null },
    select: { id: true, code: true, name: true, description: true, minAmount: true, maxAmount: true, maxPercentOfNetSalary: true },
    orderBy: { name: 'asc' },
  });

  // Per-employee ceiling: the master's % of this employee's monthly net
  // salary, capped by the absolute max. null = no ceiling.
  const ownEmployeeId = await resolveOwnEmployeeId(userId);
  const netSalary = ownEmployeeId ? await currentNetSalary(ownEmployeeId) : null;

  return NextResponse.json({
    netSalary,
    data: types.map((t) => ({ ...t, maxAllowed: loanCap(t, netSalary) })),
  });
}
