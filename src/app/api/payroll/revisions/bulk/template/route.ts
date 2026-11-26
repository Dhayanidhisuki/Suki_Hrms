/**
 * POST /api/payroll/revisions/bulk/template
 *
 * The Salary Revision bulk-upload template (.xlsx) with the company letterhead,
 * pre-filled with active employees who have a salary structure and no open
 * revision (Draft / Pending / Hold). Body (all optional):
 *   employeeIds    only these employees (the page's department / designation /
 *                  type / unit picks); left out = everyone
 *   effectiveFrom  YYYY-MM-DD pre-filled in every row
 *   revisionType   ANNUAL_INCREMENT | PROMOTION | SPECIAL pre-filled in every row
 *   blank          true = no employees, just empty rows
 * Headers X-Employee-Count / X-Skipped-No-Salary / X-Skipped-Open say who went in.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { generatedByFor, loadReportBrand } from '@/lib/reportBrandingServer';
import { generatedAt } from '@/lib/reportBranding';
import { buildRevisionWorkbook, type TemplateRow } from '@/lib/payroll/revisionBulkTemplate';
import { OPEN_REVISION_STATUSES } from '@/lib/payroll/revisionBulk';
import { revisionTypeLabel, REVISION_TYPES } from '@/lib/payroll/revisionBulkTypes';

const bodySchema = z.object({
  employeeIds: z.array(z.number().int().positive()).max(20000).optional(),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  revisionType: z.enum(REVISION_TYPES.map((t) => t.code) as [string, ...string[]]).optional().nullable(),
  blank: z.boolean().optional(),
});

const LEFT_STATUSES = ['terminated', 'resigned', 'exited', 'separated', 'inactive'];
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.revision.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  const { employeeIds, effectiveFrom, revisionType, blank } = parsed.data;
  const effective = effectiveFrom ? new Date(`${effectiveFrom}T00:00:00.000Z`) : null;

  const rows: TemplateRow[] = [];
  let skippedNoSalary = 0;
  let skippedOpen = 0;
  if (!blank) {
    const employees = await prisma.employee.findMany({
      where: {
        companyId: scope.companyId,
        deletedAt: null,
        isActive: true,
        ...(employeeIds ? { id: { in: employeeIds } } : {}),
      },
      select: {
        id: true,
        employeeCode: true,
        oldEmployeeCode: true,
        firstName: true,
        lastName: true,
        status: true,
        lifecycleState: true,
        jobInfos: {
          where: { effectiveTo: null },
          select: { department: { select: { name: true } }, designation: { select: { name: true } } },
          take: 1,
        },
      },
    });
    const working = employees.filter((e) => !LEFT_STATUSES.includes(e.status.toLowerCase()) && e.lifecycleState !== 'SEPARATED');
    const ids = working.map((e) => e.id);
    const [salaries, open] = await Promise.all([
      prisma.employeeSalaryRevision.findMany({ where: { employeeId: { in: ids }, effectiveTo: null }, select: { employeeId: true, grossSalary: true } }),
      prisma.salaryRevisionRequest.findMany({
        where: { companyId: scope.companyId, employeeId: { in: ids }, status: { in: OPEN_REVISION_STATUSES } },
        select: { employeeId: true },
      }),
    ]);
    const gross = new Map(salaries.map((s) => [s.employeeId, Number(s.grossSalary)]));
    const openSet = new Set(open.map((o) => o.employeeId));
    const code = (e: (typeof working)[number]) => e.oldEmployeeCode ?? e.employeeCode;
    working.sort((a, b) => code(a).localeCompare(code(b), undefined, { numeric: true }));
    for (const e of working) {
      if (!gross.has(e.id)) { skippedNoSalary++; continue; }
      if (openSet.has(e.id)) { skippedOpen++; continue; }
      rows.push({
        empId: code(e),
        name: `${e.firstName} ${e.lastName ?? ''}`.trim(),
        department: e.jobInfos[0]?.department?.name ?? '',
        designation: e.jobInfos[0]?.designation?.name ?? '',
        currentGross: gross.get(e.id) ?? null,
        revisionType: revisionType ? revisionTypeLabel(revisionType) : '',
        effectiveFrom: effective,
      });
    }
  }

  const brand = await loadReportBrand(scope.companyId, await generatedByFor(request.headers, scope.companyId)).catch(() => null);
  const buffer = await buildRevisionWorkbook(brand, rows, {
    title: 'Salary Revision — Bulk Upload Template',
    subtitle: `Generated ${generatedAt()}${brand?.generatedBy ? ` by ${brand.generatedBy}` : ''} · ${blank ? 'blank' : `${rows.length} employees`}`,
    blankRows: blank ? 200 : 0,
  });

  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse(buffer, {
    headers: {
      'Content-Type': XLSX_MIME,
      'Content-Disposition': `attachment; filename="salary-revision-template-${stamp}.xlsx"`,
      'X-Employee-Count': String(rows.length),
      'X-Skipped-No-Salary': String(skippedNoSalary),
      'X-Skipped-Open': String(skippedOpen),
    },
  });
}
