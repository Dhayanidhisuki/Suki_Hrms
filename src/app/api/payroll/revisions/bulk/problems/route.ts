/**
 * POST /api/payroll/revisions/bulk/problems
 *
 * "Download rows with problems": the rows still on the review screen that have
 * errors or warnings, in the template layout with a Problems column, so HR can
 * fix them in Excel and upload the file again. Body { rows } — the screen's
 * rows plus what the check said (lib/validations/revisionBulk.ts).
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { generatedByFor, loadReportBrand } from '@/lib/reportBrandingServer';
import { generatedAt } from '@/lib/reportBranding';
import { buildRevisionWorkbook } from '@/lib/payroll/revisionBulkTemplate';
import { revisionTypeLabel } from '@/lib/payroll/revisionBulkTypes';
import { bulkProblemsSchema } from '@/lib/validations/revisionBulk';

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.revision.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const parsed = bulkProblemsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const rows = parsed.data.rows.map((r) => ({
    empId: r.empId,
    name: r.employeeName || r.name || '',
    department: r.department ?? '',
    designation: r.designation ?? '',
    currentGross: r.currentGross ?? r.fileCurrentGross ?? null,
    revisionType: r.revisionType ? revisionTypeLabel(r.revisionType) : '',
    incrementPercent: r.method === 'PERCENTAGE' ? r.value : null,
    incrementAmount: r.method === 'FIXED_AMOUNT' ? r.value : null,
    revisedGross: r.method === 'REVISED_GROSS' ? r.value : null,
    effectiveFrom: r.effectiveFrom ? new Date(`${r.effectiveFrom}T00:00:00.000Z`) : null,
    remarks: r.remarks,
    problems: r.problems,
  }));

  const brand = await loadReportBrand(scope.companyId, await generatedByFor(request.headers, scope.companyId)).catch(() => null);
  const buffer = await buildRevisionWorkbook(brand, rows, {
    title: 'Salary Revision — Rows With Problems',
    subtitle: `Generated ${generatedAt()}${brand?.generatedBy ? ` by ${brand.generatedBy}` : ''} · ${rows.length} rows · fix and upload again`,
    withProblems: true,
  });
  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse(buffer, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="salary-revision-problems-${stamp}.xlsx"`,
    },
  });
}
