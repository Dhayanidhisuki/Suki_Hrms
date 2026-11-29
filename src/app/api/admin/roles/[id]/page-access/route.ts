/**
 * GET /api/admin/roles/[id]/page-access: the role's per-page list, or null (follows module permissions)
 * PUT /api/admin/roles/[id]/page-access: { pages: { "/path": "NONE" | "VIEW" | "EDIT" } | null }; null clears the list
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkAdminPermission } from '@/lib/rbac-admin';
import { getCompanyId } from '@/lib/companyScope';
import { MANAGED_PATHS } from '@/lib/pageAccess/catalog';
import { isEmployeeTabAccessKey } from '@/lib/pageAccess/employeeTabs';
import { invalidatePageAccess, isMissingTable } from '@/lib/pageAccess/server';

const schema = z.object({ pages: z.record(z.string().max(200), z.enum(['NONE', 'VIEW', 'EDIT'])).nullable() });
const NOT_READY = 'Per-page access needs migration 20261125180000_role_page_access on this database.';

async function findRole(request: NextRequest, params: Promise<{ id: string }>) {
  const permErr = await checkAdminPermission(request);
  if (permErr) return { error: permErr };
  const scope = getCompanyId(request);
  if ('error' in scope) return { error: scope.error };
  const id = Number((await params).id);
  const role = Number.isInteger(id)
    ? await prisma.role.findFirst({ where: { id, companyId: scope.companyId, deletedAt: null }, select: { id: true, code: true } })
    : null;
  return role ? { role } : { error: NextResponse.json({ error: 'Role not found' }, { status: 404 }) };
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const r = await findRole(request, params);
  if (!r.role) return r.error;
  try {
    const rows = await prisma.rolePageAccess.findMany({ where: { roleId: r.role.id }, select: { path: true, level: true } });
    return NextResponse.json({ ready: true, pages: rows.length ? Object.fromEntries(rows.map((x) => [x.path, x.level])) : null });
  } catch (err) {
    if (isMissingTable(err)) return NextResponse.json({ ready: false, pages: null });
    throw err;
  }
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const r = await findRole(request, params);
  if (!r.role) return r.error;
  const role = r.role;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  const { pages } = parsed.data;

  if (pages) {
    if (role.code === 'company-admin') {
      return NextResponse.json({ error: 'Company Admin always has full page access.' }, { status: 400 });
    }
    const unknown = Object.keys(pages).find((p) => !MANAGED_PATHS.has(p) && !isEmployeeTabAccessKey(p));
    if (unknown) return NextResponse.json({ error: `Unknown page: ${unknown}` }, { status: 400 });
    // Same lock-out guard as the permission save: never close Roles for yourself.
    if (Number(request.headers.get('x-role-id')) === role.id && pages['/admin/roles'] !== 'EDIT') {
      return NextResponse.json({ error: 'You cannot remove your own Edit on Roles: that would lock you out of role management.' }, { status: 400 });
    }
  }

  // Every managed page is stored, so a page left out of the request is closed rather than unknown.
  // Employee profile tabs are stored only when set: an unset tab follows the Employee Master page.
  const data = pages
    ? [
        ...[...MANAGED_PATHS].map((path) => ({ roleId: role.id, path, level: pages[path] ?? 'NONE' })),
        ...Object.entries(pages).filter(([k]) => isEmployeeTabAccessKey(k)).map(([path, level]) => ({ roleId: role.id, path, level })),
      ]
    : [];
  try {
    await prisma.$transaction([
      prisma.rolePageAccess.deleteMany({ where: { roleId: role.id } }),
      ...(data.length ? [prisma.rolePageAccess.createMany({ data })] : []),
    ]);
  } catch (err) {
    if (isMissingTable(err)) return NextResponse.json({ error: NOT_READY }, { status: 409 });
    throw err;
  }
  invalidatePageAccess(role.id);
  return NextResponse.json({ ready: true, pages });
}
