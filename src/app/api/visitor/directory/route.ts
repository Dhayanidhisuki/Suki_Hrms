import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkVisitorPermission } from '@/lib/rbac-visitor';
import { getCompanyId } from '@/lib/companyScope';

/**
 * GET /api/visitor/directory[?type=SUPPLIER]
 *   Name list per visitor type — drives the pass form's party dropdown and
 *   the /visitor/directory admin page.
 */
export async function GET(request: NextRequest) {
  const viewErr = await checkVisitorPermission(request, 'view');
  if (viewErr) return viewErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const type = request.nextUrl.searchParams.get('type')?.trim();
  const rows = await prisma.visitorDirectoryEntry.findMany({
    where: { companyId: scope.companyId, isActive: true, deletedAt: null, ...(type ? { visitorType: type } : {}) },
    orderBy: [{ visitorType: 'asc' }, { name: 'asc' }],
    select: { id: true, visitorType: true, name: true, contact: true },
  });
  return NextResponse.json({ data: rows });
}

/**
 * POST /api/visitor/directory { visitorType, name, contact? }
 *   Admin/HR adds a named party under a visitor type.
 */
export async function POST(request: NextRequest) {
  const manageErr = await checkVisitorPermission(request, 'create');
  if (manageErr) return manageErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const body = await request.json().catch(() => null);
  const visitorType = String(body?.visitorType ?? '').trim();
  const name = String(body?.name ?? '').trim();
  const contact = body?.contact ? String(body.contact).trim() : null;
  if (!visitorType || !name) {
    return NextResponse.json({ error: 'visitorType and name are required' }, { status: 400 });
  }

  const existing = await prisma.visitorDirectoryEntry.findFirst({
    where: { companyId: scope.companyId, visitorType, name: { equals: name } },
  });
  if (existing && !existing.deletedAt && existing.isActive) {
    return NextResponse.json({ error: 'Already in the list' }, { status: 409 });
  }

  const row = existing
    ? await prisma.visitorDirectoryEntry.update({
        where: { id: existing.id },
        data: { isActive: true, deletedAt: null, contact },
      })
    : await prisma.visitorDirectoryEntry.create({
        data: {
          companyId: scope.companyId,
          visitorType,
          name,
          contact,
          createdBy: Number(request.headers.get('x-user-id')) || null,
        },
      });
  return NextResponse.json(row, { status: 201 });
}

/**
 * DELETE /api/visitor/directory?id=123 — soft-remove an entry.
 */
export async function DELETE(request: NextRequest) {
  const manageErr = await checkVisitorPermission(request, 'create');
  if (manageErr) return manageErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const id = Number(request.nextUrl.searchParams.get('id'));
  if (!id) return NextResponse.json({ error: 'id is required' }, { status: 400 });

  await prisma.visitorDirectoryEntry.updateMany({
    where: { id, companyId: scope.companyId },
    data: { isActive: false, deletedAt: new Date() },
  });
  return NextResponse.json({ ok: true });
}
