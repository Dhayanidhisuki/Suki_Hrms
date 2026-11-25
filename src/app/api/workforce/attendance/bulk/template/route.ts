/**
 * POST /api/workforce/attendance/bulk/template
 *
 * Returns the styled attendance bulk-upload sheet (.xlsx) for the rows the page
 * is showing. The page sends its own rows; the Leave type and Shift drop-downs
 * are read from the masters here (2026-11-20), so a type added a minute ago is
 * in the next download. Generation runs here because exceljs cannot be bundled
 * into a client chunk. Same permission as the bulk upload itself.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { buildStyledAttendanceSheet } from '@/lib/attendanceBulkTemplate';
import { prisma } from '@/lib/prisma';

const MAX_ROWS = 20000;

const bodySchema = z.object({
  heading: z.string().max(120).default(''),
  fileName: z.string().max(80).default('attendance'),
  leaveTypes: z.array(z.string().max(100)).max(200).default([]),
  rows: z
    .array(
      z.object({
        empId: z.string().max(40),
        name: z.string().max(200),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        shift: z.string().max(100).nullable().optional(),
        status: z.string().max(40).nullable().optional(),
        inTime: z.string().max(10).nullable().optional(),
        outTime: z.string().max(10).nullable().optional(),
        leaveType: z.string().max(100).nullable().optional(),
        remarks: z.string().max(500).nullable().optional(),
        leaveBalance: z.string().max(200).nullable().optional(),
        otMinutes: z.number().min(0).max(1440).nullable().optional(),
        permissionMinutes: z.number().min(0).max(1440).nullable().optional(),
        lomMinutes: z.number().min(0).max(1440).nullable().optional(),
      }),
    )
    .max(MAX_ROWS),
});

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.attendance.edit');
  if (permErr) return permErr;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid rows' }, { status: 400 });
  const { rows, heading, fileName } = parsed.data;

  const [leaves, shifts] = await Promise.all([
    prisma.leaveMaster.findMany({ where: { isActive: true, deletedAt: null }, select: { name: true }, orderBy: { name: 'asc' } }),
    prisma.shiftMaster.findMany({ where: { isActive: true, deletedAt: null }, select: { name: true }, orderBy: { name: 'asc' } }),
  ]);
  const leaveTypes = leaves.length ? leaves.map((l) => l.name) : parsed.data.leaveTypes;

  const buffer = await buildStyledAttendanceSheet(rows, leaveTypes, heading, [...new Set(shifts.map((s) => s.name))]);
  const safe = fileName.replace(/[^A-Za-z0-9._-]+/g, '_') || 'attendance';
  return new NextResponse(buffer, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${safe}.xlsx"`,
    },
  });
}
