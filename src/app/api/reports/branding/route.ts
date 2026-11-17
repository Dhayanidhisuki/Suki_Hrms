/**
 * GET /api/reports/branding — the signed-in company's brand for report Excel
 * files: name, address, logo, authorised signatory and the Suki mark
 * (src/lib/reportBranding.ts draws them). Read-only.
 *
 * Any HR-side login of the company may read it (a role holding any
 * permission, or superadmin) — the same people the proxy lets into /reports
 * and the other modules whose Export Excel buttons use it. An ESS-only login
 * gets 403; the client then builds the file unbranded. The company always
 * comes from the session, never from the request.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getCompanyId } from '@/lib/companyScope';
import { hasAnyPermission } from '@/lib/rbac';
import { loadReportBrand } from '@/lib/reportBrandingServer';

export async function GET(request: NextRequest) {
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  // x-role-id / x-is-superadmin are set by the proxy from the session; a client copy is stripped.
  const isSuperAdmin = request.headers.get('x-is-superadmin') === 'true';
  const roleId = Number(request.headers.get('x-role-id'));
  if (!isSuperAdmin && !(Number.isInteger(roleId) && roleId > 0 && (await hasAnyPermission(roleId)))) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const brand = await loadReportBrand(scope.companyId);
  return NextResponse.json({ data: brand }, { headers: { 'Cache-Control': 'private, max-age=60' } });
}
