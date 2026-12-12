/**
 * GET /api/workforce/company-logo — the signed-in user's own company logo
 * (2026-12-12), for the acknowledgement envelope's seal and letterhead.
 * The company's uploaded logo: document branding, then mail branding, then
 * the Company record — shown even when PDFs are set not to print it over a
 * letterhead design. 404 when the company has none (the page
 * then shows the company's initials). Any login of the company may read it,
 * with or without an employee record; the company comes from the session.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getCompanyId } from '@/lib/companyScope';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { companyLogoImage } from '@/lib/doc-templates/branding';

export async function GET(request: NextRequest) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  // Resolved for the record only: HR and admin logins without an employee row see their company's logo too.
  await resolveOwnEmployeeId(userId);

  const logo = await companyLogoImage(scope.companyId).catch(() => null);
  if (!logo) return NextResponse.json({ error: 'No logo' }, { status: 404 });
  return new NextResponse(new Uint8Array(logo.bytes), {
    headers: {
      'Content-Type': logo.type === 'jpg' ? 'image/jpeg' : 'image/png',
      'Cache-Control': 'private, max-age=600',
    },
  });
}
