/**
 * GET    /api/masters/departments/[id]   — get single department
 * PUT    /api/masters/departments/[id]   — update department
 * DELETE /api/masters/departments/[id]   — soft-delete department
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { departmentSchema } from '@/lib/validations/master';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const { id } = await params;
  const record = await prisma.department.findFirst({
    where: { id: parseInt(id), deletedAt: null },
  });

  if (!record) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  return NextResponse.json(record);
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const { id } = await params;
  const body = await request.json();
  const parsed = departmentSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  // Check code uniqueness excluding self
  const existing = await prisma.department.findFirst({
    where: { code: parsed.data.code, NOT: { id: parseInt(id) } },
  });
  // A soft-deleted row still holds its code (the column is unique), so it blocks reuse too.
  if (existing) {
    return NextResponse.json(
      { error: existing.deletedAt ? 'This code belongs to a deleted record — use a different code' : 'Code already exists' },
      { status: 409 }
    );
  }

  const record = await prisma.department.update({
    where: { id: parseInt(id) },
    data: parsed.data,
  });

  return NextResponse.json(record);
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const { id } = await params;
  await prisma.department.update({
    where: { id: parseInt(id) },
    data: { deletedAt: new Date(), isActive: false },
  });

  return NextResponse.json({ message: 'Soft-deleted' }, { status: 200 });
}
