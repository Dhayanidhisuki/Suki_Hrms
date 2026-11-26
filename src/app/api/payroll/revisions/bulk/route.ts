/**
 * POST /api/payroll/revisions/bulk
 *
 * Body { rows: BulkRowInput[], submit: boolean }. Checks every row again
 * (lib/payroll/revisionBulk.ts) and creates a salary revision for each row with
 * no errors, the same way POST /api/payroll/revisions does (DRAFT, or into the
 * Salary Revision approval chain when submit is true). Rows are independent:
 * one failing does not stop the others. Returns one result per row.
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { flowOnHoldResponse } from '@/lib/approvalFlowAccess';
import { checkRevisionRows } from '@/lib/payroll/revisionBulk';
import { createRevisionRequest } from '@/lib/payroll/revisionCreate';
import { bulkCreateSchema } from '@/lib/validations/revisionBulk';
import type { BulkCreateResponse } from '@/lib/payroll/revisionBulkTypes';

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.revision.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const performedByUserId = Number(request.headers.get('x-user-id')) || null;
  const parsed = bulkCreateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  const { rows, submit } = parsed.data;

  if (submit) {
    const blocked = await flowOnHoldResponse(scope.companyId, 'SALARY_REVISION');
    if (blocked) return blocked;
  }

  const { results: checks } = await checkRevisionRows(scope.companyId, rows, { arrear: false });
  const out: BulkCreateResponse['results'] = [];
  // One at a time: each row is its own small set of writes, and a second row
  // for the same employee must see the first (the check above already refuses
  // repeated Emp IDs, this keeps it true under a double click too).
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const check = checks[i];
    if (check.errors.length || check.employeeId == null || !row.method || row.value == null || !row.revisionType) {
      out.push({ key: row.key, ok: false, error: check.errors[0] ?? 'Row is not complete' });
      continue;
    }
    try {
      const result = await createRevisionRequest(scope.companyId, performedByUserId, {
        employeeId: check.employeeId,
        revisionType: row.revisionType,
        revisionMethod: row.method,
        incrementPercent: row.method === 'PERCENTAGE' ? row.value : undefined,
        incrementAmount: row.method === 'FIXED_AMOUNT' ? row.value : undefined,
        revisedGross: row.method === 'REVISED_GROSS' ? row.value : undefined,
        effectiveFrom: new Date(`${row.effectiveFrom}T00:00:00.000Z`),
        remarks: row.remarks || null,
        components: check.components.map((c) => ({ salaryComponentId: c.salaryComponentId, revisedAmount: c.revisedAmount })),
        submit,
      });
      out.push(result.ok ? { key: row.key, ok: true, id: result.created.id, status: result.created.status } : { key: row.key, ok: false, error: result.error });
    } catch (err) {
      out.push({ key: row.key, ok: false, error: err instanceof Error ? err.message : 'Could not save' });
    }
  }
  return NextResponse.json({ results: out } satisfies BulkCreateResponse);
}
