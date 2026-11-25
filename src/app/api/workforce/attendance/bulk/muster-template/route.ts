/**
 * POST /api/workforce/attendance/bulk/muster-template  (2026-11-20)
 *
 * Returns the muster-format attendance sheet (.xlsx): one row per employee, a
 * column per day, day codes picked from a drop-down. The page sends the rows it
 * shows; the leave codes and the Shift drop-down are read from the masters here,
 * so whatever was added to a master is in the next download. Same permission
 * as the bulk upload itself.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { buildMusterSheet } from '@/lib/attendanceBulkTemplate';
import { MUSTER_STATUS_CODES, musterLeaveEntries } from '@/lib/attendanceMusterCodes';
import { prisma } from '@/lib/prisma';

const total = z.number().min(0).max(31 * 1440).nullable().optional();
const bodySchema = z.object({
  heading: z.string().max(120).default(''),
  fileName: z.string().max(80).default('attendance-muster'),
  year: z.number().int().min(2000).max(2100),
  month: z.number().int().min(1).max(12),
  dates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).min(1).max(31).optional(),
  rows: z
    .array(
      z.object({
        empId: z.string().max(40),
        name: z.string().max(200),
        shift: z.string().max(100).nullable().optional(),
        cells: z.array(z.string().max(20)).max(31),
        offDays: z.array(z.number().int().min(1).max(31)).max(31).optional(),
        leaveBalance: z.string().max(200).nullable().optional(),
        otTotal: total,
        permissionTotal: total,
        lomTotal: total,
      }),
    )
    .max(5000),
});

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.attendance.edit');
  if (permErr) return permErr;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid rows' }, { status: 400 });
  const { rows, heading, fileName, year, month, dates } = parsed.data;

  const [leaves, shifts] = await Promise.all([
    prisma.leaveMaster.findMany({ where: { isActive: true, deletedAt: null }, select: { code: true, name: true }, orderBy: { code: 'asc' } }),
    prisma.shiftMaster.findMany({ where: { isActive: true, deletedAt: null }, select: { name: true }, orderBy: { name: 'asc' } }),
  ]);

  const buffer = await buildMusterSheet({
    year,
    month,
    dates,
    heading,
    rows,
    statusCodes: MUSTER_STATUS_CODES.map((c) => ({ code: c.code, label: c.label })),
    leaves: musterLeaveEntries(leaves),
    shifts: [...new Set(shifts.map((s) => s.name))],
  });
  const safe = fileName.replace(/[^A-Za-z0-9._-]+/g, '_') || 'attendance-muster';
  return new NextResponse(buffer, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${safe}.xlsx"`,
    },
  });
}
