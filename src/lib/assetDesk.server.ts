/** Server half of the ESS Asset Desk (see assetDesk.ts). */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { assetDeskAllowsApi, assetDeskEmployeeId } from './assetDesk';

// Short, like the page-access cache; a change to the list clears it at once.
const CACHE_MS = 10_000;
const cache = new Map<number, { at: number; employeeId: number | null }>();

export function invalidateAssetDesk() {
  cache.clear();
}

/**
 * The login's own employee when that employee is an asset manager (active,
 * not deleted, on the Asset managers list), else null. A failed read is
 * thrown, so it never opens anything.
 */
export async function assetDeskEmployee(userId: number | string | null | undefined): Promise<number | null> {
  const id = Number(userId);
  if (!Number.isInteger(id) || id <= 0) return null;
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.employeeId;
  const employee = await prisma.employee.findFirst({
    where: { userId: id, deletedAt: null, isActive: true, assetManager: { isNot: null } },
    select: { id: true },
  });
  const employeeId = employee?.id ?? null;
  cache.set(id, { at: Date.now(), employeeId });
  return employeeId;
}

export async function isAssetDeskUser(userId: number | string | null | undefined): Promise<boolean> {
  return (await assetDeskEmployee(userId)) !== null;
}

/**
 * For the permission helpers: may this request go through as the Asset Desk?
 * Only an allowed API, only an asset manager, and only an employee of the
 * caller's own company.
 */
export async function assetDeskMayCall(request: NextRequest): Promise<boolean> {
  const path = request.nextUrl.pathname;
  if (!assetDeskAllowsApi(path, request.method)) return false;
  if (!(await isAssetDeskUser(request.headers.get('x-user-id')))) return false;
  const employeeId = assetDeskEmployeeId(path);
  if (employeeId === null) return true;
  const companyId = Number(request.headers.get('x-company-id'));
  if (!companyId) return false;
  const employee = await prisma.employee.findFirst({ where: { id: employeeId, companyId, deletedAt: null }, select: { id: true } });
  return employee !== null;
}

/** The Asset Desk's own APIs: 401 without a login, 403 unless an asset manager. */
export async function checkAssetDeskPermission(request: NextRequest): Promise<NextResponse | null> {
  const userId = request.headers.get('x-user-id');
  if (!userId) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  if (!(await isAssetDeskUser(userId))) {
    return NextResponse.json({ error: 'Only asset managers (Masters > Asset Masters) can use the Asset Desk.' }, { status: 403 });
  }
  return null;
}
