/**
 * GET /api/employees/asset-overview — the company's asset book for the admin
 * Dashboard → Asset Overview: every allocation with its employee, the asset
 * types and the active employees (src/lib/assetBook.server.ts). Read-only;
 * employee.view, company from the session.
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkEmployeePermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { loadAssetBook } from '@/lib/assetBook.server';

export async function GET(request: NextRequest) {
  const permErr = await checkEmployeePermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  return NextResponse.json(await loadAssetBook(scope.companyId));
}
