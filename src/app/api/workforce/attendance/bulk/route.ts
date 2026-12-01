/**
 * POST /api/workforce/attendance/bulk — change many employee-days at once
 * (2026-11-18): Daily / Monthly Attendance multi-select and the Excel bulk
 * upload on both pages. Body:
 *   { items: BulkItemIn[], dryRun: boolean, mode: 'select' | 'upload' }
 * dryRun = check only (the preview); otherwise the changing rows are saved.
 * See src/lib/attendanceBulk.ts for the rules.
 *
 * Permissions: workforce.attendance.edit for everything; Leave rows also need
 * workforce.leave.edit; mode 'upload' also needs workforce.attendance.bulkupload
 * (Admin > Roles) — until that permission exists in the database, attendance
 * edit is enough. Rows that set LOM also need workforce.ot.approve (the LOM
 * approval permission).
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { processAttendanceBulk } from '@/lib/attendanceBulk';

const BULK_UPLOAD_PERMISSION = 'workforce.attendance.bulkupload';
const MAX_ITEMS = 2000;

const itemSchema = z.object({
  row: z.number().int().optional(),
  employeeId: z.number().int().positive().optional(),
  employeeCode: z.string().max(40).optional(),
  date: z.string().max(20),
  status: z.string().max(40).default(''),
  inTime: z.string().max(20).nullable().optional(),
  outTime: z.string().max(20).nullable().optional(),
  remarks: z.string().max(500).nullable().optional(),
  leaveMasterId: z.number().int().positive().nullable().optional(),
  leaveType: z.string().max(100).nullable().optional(),
  halfDay: z.boolean().optional(),
  halfSession: z.enum(['first', 'second']).nullable().optional(),
  useShiftTimes: z.boolean().optional(),
  shift: z.string().max(100).nullable().optional(),
  keepIfSame: z.boolean().optional(),
  ot: z.string().max(20).nullable().optional(),
  permission: z.string().max(20).nullable().optional(),
  lom: z.string().max(20).nullable().optional(),
  decideLom: z.boolean().optional(),
});
const bodySchema = z.object({
  items: z.array(itemSchema).min(1).max(MAX_ITEMS),
  dryRun: z.boolean().default(true),
  mode: z.enum(['select', 'upload']).default('select'),
});

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.attendance.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: `Send 1 to ${MAX_ITEMS} rows at a time`, details: parsed.error.flatten() },
      { status: 400 },
    );
  }
  const { items, dryRun, mode } = parsed.data;

  if (mode === 'upload') {
    const defined = await prisma.permission.count({ where: { code: BULK_UPLOAD_PERMISSION, deletedAt: null } });
    if (defined) {
      const uploadErr = await checkSpecificPermission(request, BULK_UPLOAD_PERMISSION);
      if (uploadErr) return uploadErr;
    }
  }
  const canLeave = items.some((i) => (i.status ?? '').trim().toLowerCase() === 'leave')
    ? !(await checkSpecificPermission(request, 'workforce.leave.edit'))
    : false;

  const canLom = items.some((i) => i.lom?.trim()) ? !(await checkSpecificPermission(request, 'workforce.ot.approve')) : false;

  const userId = Number(request.headers.get('x-user-id')) || null;
  const selfEmployeeId = canLom && userId ? await resolveOwnEmployeeId(userId) : null;
  const out = await processAttendanceBulk(scope.companyId, userId, items, { dryRun, canLeave, canLom, selfEmployeeId });
  return NextResponse.json({ dryRun, ...out });
}
