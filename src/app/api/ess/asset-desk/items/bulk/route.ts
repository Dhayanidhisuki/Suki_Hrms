/**
 * POST /api/ess/asset-desk/items/bulk — Asset Desk → Asset Register → Bulk
 * Upload. Body: { rows, commit }. `rows` are the sheet rows the page read
 * from the template (src/lib/assetRegisterBulk.ts rowsFromSheet).
 *   commit false → checks every row and answers what each would add, or its
 *                  problems (nothing is saved);
 *   commit true  → checks again and adds the rows without problems, giving
 *                  units with "Allocated To" to that employee (or linking
 *                  their existing allocation), in one transaction.
 * Asset managers only, own company only.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { checkAssetDeskPermission } from '@/lib/assetDesk.server';
import { createPlannedUnits, loadBulkContext } from '@/lib/assetRegister.server';
import { BULK_COLUMNS, MAX_BULK_UNITS, checkBulkRows, type BulkRowIn } from '@/lib/assetRegisterBulk';

const cell = z.string().max(1000).optional();
const rowSchema = z.object({
  rowNo: z.number().int().positive(),
  ...Object.fromEntries(BULK_COLUMNS.map((c) => [c.field, cell])),
});
const bodySchema = z.object({
  rows: z.array(rowSchema).min(1, 'The file has no filled rows.').max(MAX_BULK_UNITS),
  commit: z.boolean().default(false),
});

export async function POST(request: NextRequest) {
  const permErr = await checkAssetDeskPermission(request);
  if (permErr) return permErr;
  const companyId = Number(request.headers.get('x-company-id'));
  if (!Number.isInteger(companyId) || companyId <= 0) return NextResponse.json({ error: 'No company on this login' }, { status: 400 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const checked = checkBulkRows(parsed.data.rows as BulkRowIn[], await loadBulkContext(companyId));
  const units = checked.flatMap((r) => r.units);
  if (units.length > MAX_BULK_UNITS) {
    return NextResponse.json({ error: `One upload can add up to ${MAX_BULK_UNITS} assets — this file has ${units.length}. Split it.` }, { status: 400 });
  }

  const rows = checked.map((r) => ({
    rowNo: r.rowNo,
    problems: r.problems,
    warnings: r.warnings,
    assetTypeName: r.assetTypeName,
    branchName: r.branchName,
    holderName: r.holderName,
    statusLabel: r.statusLabel,
    serialNumber: r.units[0]?.serialNumber ?? r.input?.serialNumber ?? null,
    tags: r.units.map((u) => u.assetTag),
    linked: r.units.some((u) => !!u.allocation?.linkAllocationId),
  }));

  if (!parsed.data.commit) return NextResponse.json({ rows });

  if (units.length === 0) return NextResponse.json({ error: 'No row is ready to add — fix the problems first.', rows }, { status: 400 });
  try {
    const result = await createPlannedUnits(companyId, units, Number(request.headers.get('x-user-id')) || null);
    return NextResponse.json({ result, rows });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      return NextResponse.json({ error: 'An asset tag in this file was just taken by someone else — upload again.' }, { status: 409 });
    }
    if (err instanceof Error && err.message.includes('changed while uploading')) return NextResponse.json({ error: err.message }, { status: 409 });
    throw err;
  }
}
