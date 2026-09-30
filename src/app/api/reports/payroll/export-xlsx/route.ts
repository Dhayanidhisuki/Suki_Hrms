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

  const spec = body as SheetSpec & { filename?: string };
  const dateColumns = spec.dateColumns ?? [];
  const buffer = await buildStyledWorkbook({
    ...spec,
    rows: reviveDates(spec.rows, dateColumns),
    totalRow: spec.totalRow ? reviveDates([spec.totalRow], dateColumns)[0] : undefined,
  });

  const filename = (spec.filename ?? 'export').replace(/[^A-Za-z0-9._-]/g, '_');
  return new NextResponse(buffer, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
  });
}
