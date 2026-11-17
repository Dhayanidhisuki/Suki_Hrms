/**
 * GET /api/reports/branding — the signed-in company's brand for report Excel
 * files: name, address, logo, authorised signatory and the Suki mark
 * (src/lib/reportBranding.ts draws them). Read-only.
 *
 * Any signed-in login of the company may read it — it is only that company's
 * own letterhead, the same one printed on its payslips and letters. The
 * company always comes from the session, never from the request.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getCompanyId } from '@/lib/companyScope';
import { loadReportBrand } from '@/lib/reportBrandingServer';

export async function GET(request: NextRequest) {
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const brand = await loadReportBrand(scope.companyId);
  return NextResponse.json({ data: brand }, { headers: { 'Cache-Control': 'private, max-age=60' } });
}
