/**
 * Purposes of visit, per visitor type — maintained at Visitor → Directory.
 *
 * GET    /api/visitor/purposes[?visitorType=]  — active purposes (any visitor-module user)
 * POST   /api/visitor/purposes {visitorType,label}  — add one   (company-admin)
 * DELETE /api/visitor/purposes?id=                  — remove one (company-admin)
 *
 * Removing is a soft delete; passes already created keep their purpose, and
 * adding the same name back to the type revives it.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkVisitorPermission } from '@/lib/rbac-visitor';
import { getCompanyId } from '@/lib/companyScope';
import { purposeValueOf } from '@/lib/visitor-purpose';

const isAdmin = (request: NextRequest) => request.headers.get('x-role-code') === 'company-admin';

export async function GET(request: NextRequest) {
  const viewErr = await checkVisitorPermission(request, 'view');
  if (viewErr) return viewErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const visitorType = request.nextUrl.searchParams.get('visitorType');
  const data = await prisma.visitorTypePurpose.findMany({
    where: { companyId: scope.companyId, isActive: true, deletedAt: null, ...(visitorType ? { visitorType } : {}) },
    orderBy: [{ visitorType: 'asc' }, { label: 'asc' }],
    select: { id: true, visitorType: true, label: true, value: true },
  });
  return NextResponse.json({ data });
}

export async function POST(request: NextRequest) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Forbidden — admin role required' }, { status: 403 });
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const body = await request.json().catch(() => ({}));
  const visitorType = String(body?.visitorType ?? '').trim();
  const label = String(body?.label ?? '').trim().replace(/\s+/g, ' ').toUpperCase();
  if (!visitorType) return NextResponse.json({ error: 'Choose a visitor type' }, { status: 400 });
  if (!label) return NextResponse.json({ error: 'Purpose is required' }, { status: 400 });
  if (label.length > 150) return NextResponse.json({ error: 'Purpose is too long (max 150)' }, { status: 400 });
  const value = purposeValueOf(label);
  if (!value) return NextResponse.json({ error: 'Purpose needs letters or numbers' }, { status: 400 });

  // Must be a real, live visitor type.
  const type = await prisma.dropdownMaster.findFirst({ where: { category: 'visitor_type', value: visitorType, isActive: true, deletedAt: null }, select: { id: true } });
  if (!type) return NextResponse.json({ error: 'Unknown visitor type' }, { status: 400 });

  const userId = Number(request.headers.get('x-user-id')) || null;
  const where = { companyId_visitorType_value: { companyId: scope.companyId, visitorType, value } };
  const existing = await prisma.visitorTypePurpose.findUnique({ where });
  if (existing && existing.deletedAt === null) {
    return NextResponse.json({ error: 'This purpose already exists for this visitor type' }, { status: 409 });
  }
  const row = existing
    ? await prisma.visitorTypePurpose.update({ where: { id: existing.id }, data: { deletedAt: null, isActive: true, label } })
    : await prisma.visitorTypePurpose.create({ data: { companyId: scope.companyId, visitorType, label, value, createdBy: userId } });
  return NextResponse.json({ id: row.id, visitorType: row.visitorType, label: row.label, value: row.value }, { status: 201 });
}

export async function DELETE(request: NextRequest) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Forbidden — admin role required' }, { status: 403 });
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const id = Number(request.nextUrl.searchParams.get('id'));
  if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 });
  const row = await prisma.visitorTypePurpose.findFirst({ where: { id, companyId: scope.companyId, deletedAt: null } });
  if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  await prisma.visitorTypePurpose.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } });
  return NextResponse.json({ ok: true });
}
