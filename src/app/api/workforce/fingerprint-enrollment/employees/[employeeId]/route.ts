/**
 * Workforce › Face Enrollment › Fingerprint — act on one employee (workforce.face.manage).
 *
 * PATCH  /api/workforce/fingerprint-enrollment/employees/[employeeId]  { allowUpdate: boolean }
 *        true  — let the employee change their fingerprint setup once (open 7
 *                days, closed as soon as they set it up again); answers any request.
 *        false — decline the request / take back a change not used yet.
 * DELETE /api/workforce/fingerprint-enrollment/employees/[employeeId]  { note? }
 *        Stop using the employee's fingerprint. They punch with their face,
 *        or set fingerprint up again.
 */

import { NextRequest, NextResponse } from 'next/server';
import { findEmployeeInCompany, getCompanyId } from '@/lib/companyScope';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { removeFingerprint, setFingerprintChangeAllowed } from '@/lib/fingerprintEnrollment';

async function guard(request: NextRequest, params: Promise<{ employeeId: string }>) {
  const permErr = await checkSpecificPermission(request, 'workforce.face.manage');
  if (permErr) return { error: permErr };
  const scope = getCompanyId(request);
  if ('error' in scope) return { error: scope.error };
  const employeeId = Number((await params).employeeId);
  const emp = employeeId ? await findEmployeeInCompany(employeeId, scope.companyId) : null;
  if (!emp) return { error: NextResponse.json({ error: 'Employee not found' }, { status: 404 }) };
  return { employeeId, userId: Number(request.headers.get('x-user-id')) || null };
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ employeeId: string }> }) {
  const g = await guard(request, params);
  if ('error' in g) return g.error;
  const body = await request.json().catch(() => null);
  if (typeof body?.allowUpdate !== 'boolean') return NextResponse.json({ error: 'allowUpdate (true/false) is required' }, { status: 400 });
  const r = await setFingerprintChangeAllowed(g.employeeId, body.allowUpdate, g.userId);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ok: true, allowedUntil: r.allowedUntil?.toISOString() ?? null });
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ employeeId: string }> }) {
  const g = await guard(request, params);
  if ('error' in g) return g.error;
  const body = await request.json().catch(() => null);
  const note = typeof body?.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 500) : 'Removed by HR';
  const removed = await removeFingerprint(g.employeeId, g.userId, note);
  return NextResponse.json({ ok: true, removed });
}
