import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkVisitorPermission } from '@/lib/rbac-visitor';

const VISITOR_CATEGORIES = [
  'visitor_type',
  'visitor_purpose',
  'visitor_food_category',
  'visitor_food_type',
  'visitor_gadgets',
];

/**
 * GET /api/visitor/options
 * Bundles all dropdown options needed by the Visitor form.
 */
export async function GET(request: NextRequest) {
  const viewErr = await checkVisitorPermission(request, 'view');
  if (viewErr) return viewErr;

  const options: Record<string, { label: string; value: string }[]> = {};

  for (const category of VISITOR_CATEGORIES) {
    const rows = await prisma.dropdownMaster.findMany({
      where: { category, isActive: true, deletedAt: null },
      orderBy: { sortOrder: 'asc' },
      select: { label: true, value: true },
    });
    options[category] = rows.map((r) => ({ label: r.label, value: r.value }));
  }

  return NextResponse.json(options);
}

/**
 * POST /api/visitor/options
 * Add a new value to one of the visitor dropdown categories.
 * Only company-admin can create new options (Vendor submodule).
 */
export async function POST(request: NextRequest) {
  const roleCode = request.headers.get('x-role-code');
  if (roleCode !== 'company-admin') {
    return NextResponse.json({ error: 'Forbidden — admin role required' }, { status: 403 });
  }

  const body = await request.json();
  const { category, label } = body;
  if (!category || !label || !VISITOR_CATEGORIES.includes(category)) {
    return NextResponse.json({ error: 'Invalid category or label' }, { status: 400 });
  }

  const value = (body.value ?? label).toString().toUpperCase().replace(/\s+/g, '_');

  // (category, value) is unique even for soft-deleted rows, so adding back a
  // value that was deleted earlier revives it instead of colliding with it.
  const existing = await prisma.dropdownMaster.findFirst({ where: { category, value } });
  if (existing && existing.deletedAt === null) {
    return NextResponse.json({ error: 'Value already exists in this category' }, { status: 409 });
  }
  if (existing) {
    const revived = await prisma.dropdownMaster.update({
      where: { id: existing.id },
      data: { isActive: true, deletedAt: null, label: label.toString().toUpperCase() },
    });
    return NextResponse.json(revived, { status: 201 });
  }

  const row = await prisma.dropdownMaster.create({
    data: { category, label: label.toString().toUpperCase(), value, isActive: true, sortOrder: 0 },
  });
  return NextResponse.json(row, { status: 201 });
}

/**
 * DELETE /api/visitor/options?category=visitor_type&value=FOO
 * Soft-remove one dropdown value — same admin-only gate as POST.
 */
export async function DELETE(request: NextRequest) {
  const roleCode = request.headers.get('x-role-code');
  if (roleCode !== 'company-admin') {
    return NextResponse.json({ error: 'Forbidden — admin role required' }, { status: 403 });
  }
  const category = request.nextUrl.searchParams.get('category');
  const value = request.nextUrl.searchParams.get('value');
  if (!category || !value || !VISITOR_CATEGORIES.includes(category)) {
    return NextResponse.json({ error: 'Invalid category or value' }, { status: 400 });
  }
  await prisma.dropdownMaster.updateMany({
    where: { category, value, deletedAt: null },
    data: { isActive: false, deletedAt: new Date() },
  });
  return NextResponse.json({ ok: true });
}
