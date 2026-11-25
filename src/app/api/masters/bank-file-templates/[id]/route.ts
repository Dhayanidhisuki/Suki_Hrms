/**
 * GET    /api/masters/bank-file-templates/:id — one bank file template.
 * PUT    /api/masters/bank-file-templates/:id — update it (Edit on the Bank File Templates page).
 * DELETE /api/masters/bank-file-templates/:id — deactivate it; payroll runs may still name it.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { getCompanyId } from '@/lib/companyScope';
import { bankFileTemplateSchema } from '@/lib/validations/master';
import { firstIssue } from '@/lib/masters/deductionRate';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;

  const record = await prisma.bankFileTemplate.findFirst({ where: { id: parseInt(id), companyId: scope.companyId } });
  if (!record) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json(record);
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;

  const existing = await prisma.bankFileTemplate.findFirst({ where: { id: parseInt(id), companyId: scope.companyId } });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  // Code is fixed once created — keep the stored one whatever the client sends.
  const stored = await prisma.bankFileTemplate.findFirst({ where: { id: parseInt(id) }, select: { code: true } });
  const incoming = await request.json().catch(() => null);
  const parsed = bankFileTemplateSchema.safeParse(incoming && stored ? { ...incoming, code: stored.code } : incoming);
  if (!parsed.success) {
    return NextResponse.json({ error: firstIssue(parsed.error), details: parsed.error.flatten() }, { status: 400 });
  }

  // (company, code) is unique.
  const clash = await prisma.bankFileTemplate.findFirst({
    where: { companyId: scope.companyId, code: parsed.data.code, NOT: { id: existing.id } },
  });
  if (clash) return NextResponse.json({ error: 'Code already exists' }, { status: 409 });

  const record = await prisma.bankFileTemplate.update({ where: { id: existing.id }, data: parsed.data });
  return NextResponse.json(record);
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;

  const existing = await prisma.bankFileTemplate.findFirst({ where: { id: parseInt(id), companyId: scope.companyId } });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  await prisma.bankFileTemplate.update({ where: { id: existing.id }, data: { isActive: false } });
  return NextResponse.json({ message: 'Deactivated' });
}
