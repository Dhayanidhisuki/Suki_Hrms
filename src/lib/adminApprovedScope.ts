/**
 * `?scope=approved` on the workforce request list routes (user decision
 * 2026-12-02): the whole company's APPROVED and REVOKED requests, newest
 * first, for the Admin to find and revoke any approval — not only the ones
 * they decided themselves (`scope=actioned`). Admin only, same rule as the
 * revoke itself (src/lib/approvalRevoke.ts). Rows have the same shape as the
 * route's `scope=actioned` rows, so the page's history table shows them as is.
 */

import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from './adminApproval';

export const ADMIN_APPROVED_SCOPE = 'approved';

/** Statuses the Admin's company-wide list shows. */
export const ADMIN_APPROVED_STATUSES = ['approved', 'revoked'];

/** Newest rows returned — enough to find a recent approval; older ones are rarely revoked. */
export const ADMIN_APPROVED_TAKE = 200;

/** 403 unless the caller is a Company Admin / super admin. */
export function adminApprovedGuard(request: NextRequest): NextResponse | null {
  if (isAdminRequest(request)) return null;
  return NextResponse.json({ error: 'Only an Admin can list every approved request.' }, { status: 403 });
}
