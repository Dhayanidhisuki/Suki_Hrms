/**
 * GET /api/workforce/my-document-types
 *   The documents an employee uploads: the active ones in Masters > Joining Documents (kept in
 *   step with the Documents module here), for the upload picker and checklist on the ESS Documents page. Any authenticated employee may browse this —
 *   it is a picklist of type names/rules, not personal data — unlike
 *   /api/platform/document/types (platform.document.admin-gated, the full
 *   HR configuration screen for creating/editing types).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { loadEmployeeJobProfile, typeAppliesTo } from '@/lib/platform/document/applicability';
import { activeJoiningCodes, syncJoiningDocumentTypesIfStale } from '@/lib/platform/document/joiningSync';

export async function GET(request: NextRequest) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  }
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  // Joining Documents added or changed in Masters show up here without anyone importing them.
  await syncJoiningDocumentTypesIfStale(scope.companyId).catch(() => undefined);
  const joining = await activeJoiningCodes();

  const data = await prisma.platformDocumentType.findMany({
    where: { companyId: scope.companyId, appliesToEntity: 'EMPLOYEE', isActive: true, code: { in: [...joining] } },
    select: {
      code: true,
      name: true,
      category: true,
      mandatoryFlag: true,
      expiryRequired: true,
      allowedFileTypes: true,
      maxFileSizeMb: true,
      maxFileCount: true,
      uploadMode: true,
      applicableDepartment: true,
      applicableDesignation: true,
      applicableEmploymentType: true,
    },
    orderBy: { code: 'asc' },
  });

  // Types limited to other departments / designations / employment types are not offered to this employee.
  const employeeId = await resolveOwnEmployeeId(userId).catch(() => null);
  const profile = employeeId ? await loadEmployeeJobProfile(employeeId) : null;
  const visible = data
    .filter((t) => typeAppliesTo(t, profile))
    .map(({ applicableDepartment, applicableDesignation, applicableEmploymentType, ...rest }) => rest);

  return NextResponse.json({ data: visible });
}
