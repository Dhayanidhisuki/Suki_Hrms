/**
 * GET /api/ess/my-assets — the company assets the signed-in employee holds
 * now (not yet returned), for the ESS dashboard's My Assets card, plus how
 * many they have returned. The full history is ESS → Profile → Assets.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveSelf } from '@/lib/essSelfEdit';

export async function GET(request: NextRequest) {
  const self = await resolveSelf(request);
  if ('error' in self) return self.error;
  const employeeId = self.employeeId;

  const [held, returnedCount] = await Promise.all([
    prisma.employeeAssetAllocation.findMany({
      where: { employeeId, returnedDate: null },
      select: {
        id: true,
        serialNumber: true,
        make: true,
        model: true,
        allocatedDate: true,
        expectedReturnDate: true,
        assetMaster: { select: { name: true } },
      },
      orderBy: { allocatedDate: 'desc' },
    }),
    prisma.employeeAssetAllocation.count({ where: { employeeId, returnedDate: { not: null } } }),
  ]);

  return NextResponse.json({
    data: held.map(({ assetMaster, ...a }) => ({ ...a, assetTypeName: assetMaster.name })),
    returnedCount,
  });
}
