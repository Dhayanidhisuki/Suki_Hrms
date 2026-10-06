/**
 * GET /api/performance/rating-scales — active rating bands for this company
 * (BRD §21 configurable scale, Q4). Read-only list; bands are managed via
 * seed/admin data entry — no CRUD UI yet (not part of this build pass).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';

export async function GET(request: NextRequest) {
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const rows = await prisma.ratingScale.findMany({
    where: { companyId: scope.companyId, isActive: true },
    orderBy: { sortOrder: 'asc' },
  });
  return NextResponse.json({ data: rows });
}
