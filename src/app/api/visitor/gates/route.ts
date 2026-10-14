/**
 * Visitor gates — the list an admin maintains at Visitor → Directory.
 *
 * GET    /api/visitor/gates          — active gates (any visitor-module user)
 * POST   /api/visitor/gates          — add a gate        (company-admin)
 * DELETE /api/visitor/gates?id=      — retire a gate     (company-admin)
 *
 * A retired gate is soft-deleted; passes and logins already pointing at it
 * keep their reference (the name still resolves) but it stops being offered.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkVisitorPermission } from '@/lib/rbac-visitor';
import { getCompanyId } from '@/lib/companyScope';

const isAdmin = (request: NextRequest) => request.headers.get('x-role-code') === 'company-admin';

export async function GET(request: NextRequest) {
  const viewErr = await checkVisitorPermission(request, 'view');
  if (viewErr) return viewErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const data = await prisma.visitorGate.findMany({
    where: { companyId: scope.companyId, deletedAt: null, isActive: true },
    orderBy: { name: 'asc' },
    select: { id: true, name: true },
  });
  return NextResponse.json({ data });
}

export async function POST(request: NextRequest) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Forbidden — admin role required' }, { status: 403 });
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const body = await request.json().catch(() => ({}));
  const name = String(body?.name ?? '').trim().replace(/\s+/g, ' ');
  if (!name) return NextResponse.json({ error: 'Gate name is required' }, { status: 400 });
  if (name.length > 100) return NextResponse.json({ error: 'Gate name is too long (max 100)' }, { status: 400 });

  // The unique index is on (companyId, name) regardless of deletedAt, so a
  // retired gate with the same name is revived instead of colliding.
  const existing = await prisma.visitorGate.findUnique({ where: { companyId_name: { companyId: scope.companyId, name } } });
  if (existing && existing.deletedAt === null) {
    return NextResponse.json({ error: 'A gate with this name already exists' }, { status: 409 });
  }
  const userId = Number(request.headers.get('x-user-id')) || null;
  const row = existing
    ? await prisma.visitorGate.update({ where: { id: existing.id }, data: { deletedAt: null, isActive: true } })
    : await prisma.visitorGate.create({ data: { companyId: scope.companyId, name, createdBy: userId } });
  return NextResponse.json({ id: row.id, name: row.name }, { status: 201 });
}

export async function DELETE(request: NextRequest) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Forbidden — admin role required' }, { status: 403 });
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const id = Number(request.nextUrl.searchParams.get('id'));
  if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 });

  const gate = await prisma.visitorGate.findFirst({ where: { id, companyId: scope.companyId, deletedAt: null } });
  if (!gate) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  // A live Security login or an unfinished pass still depends on this gate —
  // retiring it would strand them, so make the admin move them first.
  const [logins, openPasses] = await Promise.all([
    prisma.user.count({ where: { companyId: scope.companyId, gateId: id, deletedAt: null, isActive: true } }),
    prisma.visitorGatePass.count({
      where: { companyId: scope.companyId, gateId: id, deletedAt: null, status: { in: ['PENDING_APPROVAL', 'APPROVED', 'CHECKED_IN'] } },
    }),
  ]);
  if (logins > 0) {
    return NextResponse.json({ error: `${logins} Security login${logins === 1 ? ' is' : 's are'} assigned to this gate — reassign them first` }, { status: 409 });
  }
  if (openPasses > 0) {
    return NextResponse.json({ error: `${openPasses} active pass${openPasses === 1 ? '' : 'es'} still use this gate — wait for them to finish or change their gate` }, { status: 409 });
  }

  await prisma.visitorGate.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } });
  return NextResponse.json({ ok: true });
}
