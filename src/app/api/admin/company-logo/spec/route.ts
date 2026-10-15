/**
 * GET /api/admin/company-logo/spec — the size / shape a company logo must
 * have to fit the templates' logo box, plus the current logo's pixel size.
 *   → { spec: LogoSpec | null, current: { width, height } | null }
 * spec is null while no active template has a logo field (any logo is accepted).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { readStoredFile } from '@/lib/file-storage';
import { imagePixelSize, logoSpecFor } from '@/lib/logo-spec';
import { companyLogoSlot } from '@/lib/logo-slot';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'masters.org.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const slot = await companyLogoSlot(scope.companyId);
  const company = await prisma.company.findUnique({ where: { id: scope.companyId }, select: { logoFilePath: true } });
  let current: { width: number; height: number } | null = null;
  if (company?.logoFilePath) {
    try {
      current = imagePixelSize(new Uint8Array(await readStoredFile(company.logoFilePath)));
    } catch {
      current = null;
    }
  }
  return NextResponse.json({ spec: slot ? logoSpecFor(slot) : null, current });
}
