/**
 * Masters > Asset Masters → Asset managers: one list, for every asset type,
 * of the employees who run the ESS Asset Desk (see src/lib/assetDesk.ts).
 *
 * GET /api/masters/asset-managers — the caller's company's managers
 * PUT /api/masters/asset-managers — { employeeIds: number[] } replaces that list
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { invalidateAssetDesk } from '@/lib/assetDesk.server';
import { empId } from '@/lib/employeeId';

const putSchema = z.object({ employeeIds: z.array(z.number().int().positive()).max(50) });

function companyOf(request: NextRequest): number | null {
  const id = Number(request.headers.get('x-company-id'));
  return Number.isInteger(id) && id > 0 ? id : null;
}

async function listManagers(companyId: number) {
  const rows = await prisma.assetManager.findMany({
    where: { employee: { companyId, deletedAt: null } },
    select: {
      employee: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          employeeCode: true,
          oldEmployeeCode: true,
          isActive: true,
          jobInfos: { where: { effectiveTo: null }, take: 1, select: { designation: { select: { name: true } } } },
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  });
  return rows.map(({ employee: e }) => ({
    employeeId: e.id,
    empId: empId(e),
    name: [e.firstName, e.lastName].filter(Boolean).join(' ').trim(),
    designation: e.jobInfos[0]?.designation?.name ?? null,
    isActive: e.isActive,
  }));
}

export async function GET(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const companyId = companyOf(request);
  if (!companyId) return NextResponse.json({ error: 'No company on this login' }, { status: 400 });
  return NextResponse.json({ data: await listManagers(companyId) });
}

export async function PUT(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const companyId = companyOf(request);
  if (!companyId) return NextResponse.json({ error: 'No company on this login' }, { status: 400 });
  const parsed = putSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const wanted = [...new Set(parsed.data.employeeIds)];
  const found = await prisma.employee.findMany({
    where: { id: { in: wanted }, companyId, deletedAt: null, isActive: true },
    select: { id: true },
  });
  if (found.length !== wanted.length) {
    return NextResponse.json({ error: 'Pick active employees of this company only.' }, { status: 400 });
  }

  await prisma.$transaction([
    prisma.assetManager.deleteMany({ where: { employee: { companyId }, employeeId: { notIn: wanted } } }),
    ...wanted.map((employeeId) =>
      prisma.assetManager.upsert({ where: { employeeId }, create: { employeeId }, update: {} })
    ),
  ]);
  invalidateAssetDesk();
  return NextResponse.json({ data: await listManagers(companyId) });
}
