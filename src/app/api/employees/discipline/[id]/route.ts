/**
 * Discipline register — one incident.
 * PATCH  { incidentDate?, incidentType?, severity?, description?, actionTaken?, letterId?, status?, closingNote? }
 *        status WITHDRAWN takes it out of the appraisal; a closing note is needed to close or withdraw.
 * DELETE soft-deletes it.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { incidentUpdateSchema, toDateOnly } from '@/lib/discipline/incident';
import { safeErrorMessage } from '@/lib/safeError';

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const permErr = await checkSpecificPermission(request, 'employee.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const id = Number((await params).id);
  const parsed = incidentUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Validation failed' }, { status: 400 });
  const d = parsed.data;
  try {
    const row = await prisma.disciplineIncident.findFirst({ where: { id, companyId: scope.companyId, deletedAt: null } });
    if (!row) return NextResponse.json({ error: 'Incident not found' }, { status: 404 });
    if (d.status && d.status !== 'OPEN' && d.status !== row.status && !(d.closingNote ?? row.closingNote)?.trim()) {
      return NextResponse.json({ error: 'Add a closing note to close or withdraw the incident' }, { status: 400 });
    }
    if (d.letterId) {
      const l = await prisma.generatedHrLetter.findFirst({ where: { id: d.letterId, companyId: scope.companyId, employeeId: row.employeeId }, select: { id: true } });
      if (!l) return NextResponse.json({ error: 'That letter was not issued to this employee' }, { status: 400 });
    }
    const updated = await prisma.disciplineIncident.update({
      where: { id },
      data: {
        ...(d.incidentDate ? { incidentDate: toDateOnly(d.incidentDate) } : {}),
        ...(d.incidentType ? { incidentType: d.incidentType } : {}),
        ...(d.severity ? { severity: d.severity } : {}),
        ...(d.description ? { description: d.description } : {}),
        ...(d.actionTaken ? { actionTaken: d.actionTaken } : {}),
        ...(d.letterId !== undefined ? { letterId: d.letterId } : {}),
        ...(d.status ? { status: d.status } : {}),
        ...(d.closingNote !== undefined ? { closingNote: d.closingNote } : {}),
      },
    });
    return NextResponse.json(updated);
  } catch (err) {
    console.error('[discipline] PATCH failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not update the incident') }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const permErr = await checkSpecificPermission(request, 'employee.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const id = Number((await params).id);
  try {
    const row = await prisma.disciplineIncident.findFirst({ where: { id, companyId: scope.companyId, deletedAt: null }, select: { id: true } });
    if (!row) return NextResponse.json({ error: 'Incident not found' }, { status: 404 });
    await prisma.disciplineIncident.update({ where: { id }, data: { deletedAt: new Date() } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[discipline] DELETE failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not delete the incident') }, { status: 500 });
  }
}
