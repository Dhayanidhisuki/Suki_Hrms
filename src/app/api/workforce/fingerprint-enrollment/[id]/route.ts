/**
 * POST /api/workforce/fingerprint-enrollment/[id]  { action: 'confirm' | 'reject', note? }
 *
 * Workforce › Face Enrollment › Fingerprint (workforce.face.manage).
 *   confirm — the fingerprint setup in use is the employee's own (on their phone).
 *   reject  — it stops working at once; the employee sets it up again and sees the note.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getCompanyId } from '@/lib/companyScope';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { confirmFingerprint, rejectFingerprint } from '@/lib/fingerprintEnrollment';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkSpecificPermission(request, 'workforce.face.manage');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const id = Number((await params).id);
  if (!id) return NextResponse.json({ error: 'Invalid id' }, { status: 400 });
  const userId = Number(request.headers.get('x-user-id')) || null;

  const body = await request.json().catch(() => null);
  const action = body?.action;
  if (action === 'confirm') {
    const r = await confirmFingerprint({ id, companyId: scope.companyId, userId });
    return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: r.status });
  }
  if (action === 'reject') {
    const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 500) : '';
    if (!note) return NextResponse.json({ error: 'Say why — the employee sees this note.' }, { status: 400 });
    const r = await rejectFingerprint({ id, companyId: scope.companyId, userId, note });
    return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: r.status });
  }
  return NextResponse.json({ error: "action must be 'confirm' or 'reject'" }, { status: 400 });
}
