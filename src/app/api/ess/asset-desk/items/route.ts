/**
 * POST /api/ess/asset-desk/items — Asset Desk → Asset Register → + Add Asset.
 * Adds one unit, or `quantity` identical units (blank tag and serial), to the
 * company's register — In Stock, Under Repair or Retired, kept at a branch.
 * Same checks as the bulk upload (src/lib/assetRegisterBulk.ts): unique tag and
 * serial, a branch when the company has any; a blank tag gets the next
 * "<TYPE CODE>-0001". Asset managers only.
 */

import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { checkAssetDeskPermission } from '@/lib/assetDesk.server';
import { assetItemBodySchema, createPlannedUnits, loadBulkContext } from '@/lib/assetRegister.server';
import { planDrafts } from '@/lib/assetRegisterBulk';

export async function POST(request: NextRequest) {
  const permErr = await checkAssetDeskPermission(request);
  if (permErr) return permErr;
  const companyId = Number(request.headers.get('x-company-id'));
  if (!Number.isInteger(companyId) || companyId <= 0) return NextResponse.json({ error: 'No company on this login' }, { status: 400 });

  const parsed = assetItemBodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const ctx = await loadBulkContext(companyId);
  const [row] = planDrafts(
    [{ rowNo: 1, input: null, problems: [], warnings: [], draft: { ...parsed.data, employeeId: null, allocatedDate: null, ipAddress: null } }],
    ctx,
  );
  if (row.problems.length) return NextResponse.json({ error: row.problems.join(' ') }, { status: 400 });

  try {
    const result = await createPlannedUnits(companyId, row.units, Number(request.headers.get('x-user-id')) || null);
    return NextResponse.json({ ...result, tags: row.units.map((u) => u.assetTag) }, { status: 201 });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      return NextResponse.json({ error: 'That asset tag was just taken — save again.' }, { status: 409 });
    }
    throw err;
  }
}
