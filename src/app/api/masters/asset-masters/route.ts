import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { typedOrNextCode } from '@/lib/master-code';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { assetMasterSchema } from '@/lib/validations/master';
import { readQuantityInput, setTypeQuantity, stockByMaster } from '@/lib/assetRegister.server';

export async function GET(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const { searchParams } = new URL(request.url);
  const page = parseInt(searchParams.get('page') ?? '1');
  const limit = parseInt(searchParams.get('limit') ?? '20');
  const search = searchParams.get('search') ?? '';
  // 'active' | 'inactive'; anything else (including absent) means no filter,
  // so an existing caller that never sends it keeps seeing every row.
  const status = searchParams.get('status');

  const where = {
    deletedAt: null,
    ...(status === 'active' ? { isActive: true } : status === 'inactive' ? { isActive: false } : {}),
    ...(search ? { OR: [{ code: { contains: search } }, { name: { contains: search } }] } : {}),
  };

  const [data, total] = await Promise.all([
    prisma.assetMaster.findMany({ where, skip: (page - 1) * limit, take: limit, orderBy: { createdAt: 'desc' } }),
    prisma.assetMaster.count({ where }),
  ]);

  // Stock of each type for the caller's company (asset register + allocations):
  // with employees, in stock, under repair. Types are shared; counts are not.
  const companyId = Number(request.headers.get('x-company-id'));
  const stock = Number.isInteger(companyId) && companyId > 0 ? await stockByMaster(companyId, data.map((d) => d.id)) : null;
  const rows = stock ? data.map((d) => ({ ...d, ...stock.get(d.id) })) : data;

  // The company's branches, for the form's "Kept at Branch" (Total Quantity).
  const branches = stock
    ? await prisma.unit.findMany({ where: { companyId, deletedAt: null }, select: { id: true, name: true }, orderBy: { name: 'asc' } })
    : [];

  return NextResponse.json({ data: rows, branches, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
}

export async function POST(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const body = await request.json();
  // A typed code is kept; a blank one gets the next in sequence (AST001, AST002…).
  const taken = await prisma.assetMaster.findMany({ select: { code: true } });
  const resolved = typedOrNextCode(body?.code, taken.map((r) => r.code), 'AST');
  if ('error' in resolved) return NextResponse.json({ error: resolved.error }, { status: 409 });
  const { code } = resolved;
  const parsed = assetMasterSchema.safeParse({ ...body, code });
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const existing = await prisma.assetMaster.findUnique({ where: { code: parsed.data.code } });
  // A soft-deleted row still holds its code (the column is unique), so it blocks reuse too.
  if (existing) return NextResponse.json({ error: existing.deletedAt ? 'This code belongs to a deleted record — use a different code' : 'Code already exists' }, { status: 409 });

  // Total Quantity (optional): this company's In Stock units of the new type.
  const qty = await readQuantityInput(request.headers, body);
  if (qty && 'error' in qty) return NextResponse.json({ error: qty.error }, { status: 400 });
  if (qty && qty.target > 0 && qty.unitId == null) {
    const branches = await prisma.unit.count({ where: { companyId: qty.companyId, deletedAt: null } });
    if (branches) return NextResponse.json({ error: 'Pick the branch where this stock is kept.' }, { status: 400 });
  }

  const record = await prisma.assetMaster.create({ data: parsed.data });
  if (qty && qty.target > 0) {
    const stockError = await setTypeQuantity(qty.companyId, record.id, qty.target, qty.unitId, qty.userId);
    if (stockError) return NextResponse.json({ error: `Asset type saved, but stock was not added: ${stockError}` }, { status: 400 });
  }
  return NextResponse.json(record, { status: 201 });
}
