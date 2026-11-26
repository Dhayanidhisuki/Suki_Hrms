/**
 * POST /api/payroll/revisions/bulk/check
 *
 * Body { rows: BulkRowInput[] } (src/lib/payroll/revisionBulkTypes.ts).
 * Returns, per row, the employee, current and revised gross, component split,
 * arrear estimate and errors / warnings, plus whether the Salary Revision
 * approval flow is on hold. Saves nothing.
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { checkRevisionRows } from '@/lib/payroll/revisionBulk';
import { bulkCheckSchema } from '@/lib/validations/revisionBulk';

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.revision.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const parsed = bulkCheckSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  return NextResponse.json(await checkRevisionRows(scope.companyId, parsed.data.rows));
}
