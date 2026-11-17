/**
 * POST /api/reports/payroll/export-xlsx
 *
 * Takes a SheetSpec from the page and returns a styled .xlsx. Generation runs
 * here rather than in the browser because exceljs cannot be bundled into a
 * client chunk — doing so broke hydration on every page that imported it.
 *
 * The page still owns the spec (columns, rows, totals, which filters are
 * applied), so the .xlsx and the .csv cannot disagree.
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { buildStyledWorkbook } from '@/lib/payroll/incentiveWorkbook';
import type { SheetSpec, Cell } from '@/lib/payroll/incentiveExport';
import { getCompanyId } from '@/lib/companyScope';
import { loadReportBrand } from '@/lib/reportBrandingServer';

/** JSON has no Date, so the columns flagged as dates are revived here. */
function reviveDates(rows: Cell[][], dateColumns: number[]): Cell[][] {
  if (dateColumns.length === 0) return rows;
  const set = new Set(dateColumns);
  return rows.map((r) => r.map((v, i) => (set.has(i) && typeof v === 'string' && v ? new Date(v) : v)));
}

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.view');
  if (permErr) return permErr;

  const body = await request.json().catch(() => null);
  if (!body || !Array.isArray(body.header) || !Array.isArray(body.rows)) {
    return NextResponse.json({ error: 'A sheet specification is required' }, { status: 400 });
  }

  const spec = body as SheetSpec & { filename?: string; generatedBy?: string };
  const dateColumns = spec.dateColumns ?? [];
  // The company's letterhead for the top of the sheet. A brand that cannot be
  // read must never stop the export: the file is then built with its title rows.
  const scope = getCompanyId(request);
  const generatedBy = typeof spec.generatedBy === 'string' ? spec.generatedBy.slice(0, 100) : '';
  const brand = 'error' in scope ? null : await loadReportBrand(scope.companyId, generatedBy).catch(() => null);
  const buffer = await buildStyledWorkbook({
    ...spec,
    rows: reviveDates(spec.rows, dateColumns),
    totalRow: spec.totalRow ? reviveDates([spec.totalRow], dateColumns)[0] : undefined,
  }, brand);

  const filename = (spec.filename ?? 'export').replace(/[^A-Za-z0-9._-]/g, '_');
  return new NextResponse(buffer, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
  });
}
