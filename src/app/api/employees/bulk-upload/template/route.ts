/**
 * POST /api/employees/bulk-upload/template
 *
 * Returns the styled Employee bulk-upload template (.xlsx). The page sends the
 * Reference Lists columns it already loaded from the masters, so the lists
 * are the caller's own company data; everything else in the workbook is fixed
 * (lib/employee-bulk-import.ts). Generation runs here because exceljs cannot
 * be bundled into a client chunk.
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { buildStyledEmployeeTemplate } from '@/lib/employee-bulk-template-xlsx';

const MAX_COLUMNS = 50;
const MAX_ROWS = 20000;

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'employee.create');
  if (permErr) return permErr;

  const body = await request.json().catch(() => null);
  const columns: unknown = body?.referenceColumns;
  const valid =
    Array.isArray(columns) &&
    columns.length > 0 &&
    columns.length <= MAX_COLUMNS &&
    columns.every((c) => Array.isArray(c) && c.length >= 1 && c.length <= MAX_ROWS && c.every((v) => typeof v === 'string'));
  if (!valid) {
    return NextResponse.json({ error: 'referenceColumns must be a non-empty list of string columns' }, { status: 400 });
  }

  const buffer = await buildStyledEmployeeTemplate(columns as string[][]);
  return new NextResponse(buffer, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="employee-bulk-upload-template.xlsx"',
    },
  });
}
