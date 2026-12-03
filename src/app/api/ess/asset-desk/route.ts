/**
 * GET /api/ess/asset-desk — everything the ESS Asset Desk page shows, for an
 * asset manager (Masters > Asset Masters → Asset managers) only: every asset
 * allocation in their company, the asset types, and the active employees to
 * allocate to (src/lib/assetBook.server.ts). Changes go through the existing
 * asset APIs, which let an asset manager through for their own company
 * (src/lib/assetDesk.server.ts).
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkAssetDeskPermission } from '@/lib/assetDesk.server';
import { loadAssetBook } from '@/lib/assetBook.server';

export async function GET(request: NextRequest) {
  const permErr = await checkAssetDeskPermission(request);
  if (permErr) return permErr;
  const companyId = Number(request.headers.get('x-company-id'));
  if (!Number.isInteger(companyId) || companyId <= 0) return NextResponse.json({ error: 'No company on this login' }, { status: 400 });
  return NextResponse.json(await loadAssetBook(companyId));
}
