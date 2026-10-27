/**
 * GET    /api/masters/state-pt-configs/:id — one state PT config.
 * PUT    /api/masters/state-pt-configs/:id — update it (Edit on the State PT Config page).
 * DELETE /api/masters/state-pt-configs/:id — deactivate it; rows stay for history.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { getCompanyId } from '@/lib/companyScope';
import { statePtConfigSchema } from '@/lib/validations/master';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;

  const record = await prisma.statePtConfig.findFirst({ where: { id: parseInt(id), companyId: scope.companyId } });
  if (!record) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json(record);
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;

  const existing = await prisma.statePtConfig.findFirst({ where: { id: parseInt(id), companyId: scope.companyId } });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  // Code is fixed once created — keep the stored one whatever the client sends.
  const stored = await prisma.statePtConfig.findFirst({ where: { id: parseInt(id) }, select: { code: true } });
  const incoming = await request.json().catch(() => null);
  const parsed = statePtConfigSchema.safeParse(incoming && stored ? { ...incoming, code: stored.code } : incoming);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  // (company, state, effectiveFrom) is unique.
  const clash = await prisma.statePtConfig.findFirst({
    where: { companyId: scope.companyId, state: parsed.data.state, effectiveFrom: parsed.data.effectiveFrom, NOT: { id: existing.id } },
  });
  if (clash) return NextResponse.json({ error: 'A PT config for this state already starts on this date' }, { status: 409 });

  const record = await prisma.statePtConfig.update({ where: { id: existing.id }, data: parsed.data });
  return NextResponse.json(record);
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;

  const existing = await prisma.statePtConfig.findFirst({ where: { id: parseInt(id), companyId: scope.companyId } });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  await prisma.statePtConfig.update({ where: { id: existing.id }, data: { isActive: false } });
  return NextResponse.json({ message: 'Deactivated' });
}
