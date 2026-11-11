/**
 * Workforce › Face Enrollment — act on one employee (workforce.face.manage).
 *
 * POST   /api/workforce/face-enrollment/employees/[employeeId]
 *        { photos: [{ pose, photo }], consentConfirmed: true }
 *        HR captures the five photos in person. HR confirms the employee
 *        agreed (recorded as their consent if not given yet); the set is in
 *        use at once, counts as checked and replaces any set in use.
 * PATCH  /api/workforce/face-enrollment/employees/[employeeId]  { allowUpdate: boolean }
 *        true  — let the employee replace their photos once (open 7 days,
 *                closed as soon as they save new ones); answers any request.
 *        false — decline the request / take back an update not used yet.
 * DELETE /api/workforce/face-enrollment/employees/[employeeId]  { note? }
 *        Delete every face photo of the employee. Punches are compared with
 *        the profile photo again; the employee can set up again.
 */

import { NextRequest, NextResponse, after } from 'next/server';
import { prisma } from '@/lib/prisma';
import { findEmployeeInCompany, getCompanyId } from '@/lib/companyScope';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { recheckRecentPunches, removeFaceData, setUpdateAllowed, submitEnrollment } from '@/lib/faceEnrollment';

async function guard(request: NextRequest, params: Promise<{ employeeId: string }>) {
  const permErr = await checkSpecificPermission(request, 'workforce.face.manage');
  if (permErr) return { error: permErr };
  const scope = getCompanyId(request);
  if ('error' in scope) return { error: scope.error };
  const employeeId = Number((await params).employeeId);
  const emp = employeeId ? await findEmployeeInCompany(employeeId, scope.companyId) : null;
  if (!emp) return { error: NextResponse.json({ error: 'Employee not found' }, { status: 404 }) };
  return { companyId: scope.companyId, employeeId, consentAt: emp.faceConsentAt, userId: Number(request.headers.get('x-user-id')) || null };
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ employeeId: string }> }) {
  const g = await guard(request, params);
  if ('error' in g) return g.error;
  const body = await request.json().catch(() => null);
  if (body?.consentConfirmed !== true) return NextResponse.json({ error: 'Confirm that the employee agreed to the use of their face photos.' }, { status: 400 });
  if (!Array.isArray(body?.photos)) return NextResponse.json({ error: 'photos is required' }, { status: 400 });

  const result = await submitEnrollment({ companyId: g.companyId, employeeId: g.employeeId, origin: 'hr', userId: g.userId, photos: body.photos });
  if (!result.ok) return NextResponse.json({ error: result.error, problems: result.problems ?? null }, { status: result.status });
  if (!g.consentAt) await prisma.employee.update({ where: { id: g.employeeId }, data: { faceConsentAt: new Date() } });
  after(() => recheckRecentPunches(g.employeeId).catch(() => {}));
  return NextResponse.json(result);
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ employeeId: string }> }) {
  const g = await guard(request, params);
  if ('error' in g) return g.error;
  const body = await request.json().catch(() => null);
  if (typeof body?.allowUpdate !== 'boolean') return NextResponse.json({ error: 'allowUpdate (true/false) is required' }, { status: 400 });
  const until = await setUpdateAllowed(g.employeeId, body.allowUpdate, g.userId);
  return NextResponse.json({ ok: true, allowedUntil: until?.toISOString() ?? null });
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ employeeId: string }> }) {
  const g = await guard(request, params);
  if ('error' in g) return g.error;
  const body = await request.json().catch(() => null);
  const note = typeof body?.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 500) : 'Removed by HR';
  const removed = await removeFaceData(g.employeeId, g.userId, note);
  return NextResponse.json({ ok: true, removed });
}
