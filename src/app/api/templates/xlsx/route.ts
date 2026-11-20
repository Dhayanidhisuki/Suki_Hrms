/**
 * POST /api/templates/xlsx  (2026-11-20)
 *
 * Turns a bulk-upload template the page built (sheets of plain rows) into an
 * .xlsx with in-cell drop-downs on its master-data columns. The browser can't
 * write Excel data validation itself, so templates come through here. Nothing
 * is read from or written to the database: the page sends the rows and the
 * lists it just loaded from the masters, and gets the same data back as a file.
 * Any signed-in user may call it (it only echoes what it is sent).
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCompanyId } from '@/lib/companyScope';
import { verifyTokenNode } from '@/lib/jwt';
import { SESSION_COOKIE } from '@/lib/session';
import { buildWorkbookWithDropdowns } from '@/lib/xlsxDropdowns';

const cell = z.union([z.string().max(5000), z.number(), z.boolean(), z.null()]);

const bodySchema = z.object({
  fileName: z.string().max(100).default('template'),
  sheets: z
    .array(
      z.object({
        name: z.string().min(1).max(31),
        rows: z.array(z.array(cell).max(200)).max(20000),
        cols: z.array(z.number().min(1).max(255)).max(200).optional(),
        textCols: z.array(z.number().int().min(0).max(199)).max(200).optional(),
        hidden: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(12),
  dropdowns: z
    .array(
      z.object({
        sheet: z.string().max(31),
        header: z.string().max(200),
        values: z.array(z.string().max(255)).max(5000).optional(),
        source: z.object({ sheet: z.string().max(31), header: z.string().max(200) }).optional(),
        toRow: z.number().int().min(2).max(20001).optional(),
      }),
    )
    .max(60)
    .default([]),
});

export async function POST(request: NextRequest) {
  // Signed-in users only: a valid session token, and a company in scope.
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!token || !verifyTokenNode(token)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const company = getCompanyId(request);
  if ('error' in company) return company.error;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid template' }, { status: 400 });
  const { fileName, sheets, dropdowns } = parsed.data;

  const buffer = await buildWorkbookWithDropdowns(sheets, dropdowns);
  const safe = fileName.replace(/\.xlsx$/i, '').replace(/[^A-Za-z0-9._-]+/g, '_') || 'template';
  return new NextResponse(buffer, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${safe}.xlsx"`,
    },
  });
}
