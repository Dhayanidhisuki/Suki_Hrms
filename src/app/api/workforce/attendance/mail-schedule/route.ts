/**
 * GET /api/workforce/attendance/mail-schedule
 *   This company's attendance-mail schedule (defaults when never saved), the
 *   roles HR can send the summary to, whether a mail server is set up, and
 *   the latest runs.
 * PUT /api/workforce/attendance/mail-schedule
 *   Save the schedule. The scheduler (src/lib/attendanceMail/scheduler.ts)
 *   reads it every minute, so a changed time applies straight away.
 *
 * Permission: workforce.attendance.view (GET), workforce.attendance.edit (PUT).
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { isMailConfigured } from '@/lib/email/mailTransport';
import { isEmail, isTableMissing, loadSchedule, splitList } from '@/lib/attendanceMail/send';

const TIME = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm');
const DAYS = z.string().refine((s) => splitList(s).every((d) => /^[0-6]$/.test(d)), 'Days are 0–6');
const FOR = z.enum(['TODAY', 'YESTERDAY']);

const scheduleSchema = z.object({
  employeeDailyEnabled: z.boolean(),
  employeeDailyTime: TIME,
  employeeDailyFor: FOR,
  employeeDailyDays: DAYS,
  skipNonWorkingDays: z.boolean(),
  hrDailyEnabled: z.boolean(),
  hrDailyTime: TIME,
  hrDailyFor: FOR,
  hrDailyDays: DAYS,
  hrRoleIds: z.string().max(500).nullable(),
  hrExtraEmails: z.string().max(1000).nullable()
    .refine((s) => splitList(s).every(isEmail), 'One of the extra emails is not a valid address'),
  hrAttachExcel: z.boolean(),
  weeklyEnabled: z.boolean(),
  weekStartDay: z.union([z.literal(0), z.literal(1)]),
  weeklySendDay: z.number().int().min(0).max(6),
  weeklyTime: TIME,
  weeklyToEmployees: z.boolean(),
  weeklyToHr: z.boolean(),
  weeklyToManagers: z.boolean(),
});

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.attendance.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const [schedule, roles, logs, mailConfigured, activeEmployees, withOfficeEmail] = await Promise.all([
    loadSchedule(scope.companyId),
    prisma.role.findMany({
      where: { companyId: scope.companyId, deletedAt: null, isActive: true },
      select: {
        id: true,
        name: true,
        users: {
          where: { isActive: true, deletedAt: null },
          select: { employee: { select: { firstName: true, lastName: true, officeEmail: true, isActive: true, deletedAt: true } } },
        },
      },
      orderBy: { name: 'asc' },
    }),
    prisma.attendanceMailLog
      .findMany({ where: { companyId: scope.companyId }, orderBy: { startedAt: 'desc' }, take: 15 })
      .then((rows) => ({ rows, missing: false }))
      .catch((err) => {
        if (isTableMissing(err)) return { rows: [], missing: true };
        throw err;
      }),
    isMailConfigured(),
    prisma.employee.count({ where: { companyId: scope.companyId, deletedAt: null, isActive: true } }),
    prisma.employee.count({ where: { companyId: scope.companyId, deletedAt: null, isActive: true, officeEmail: { not: null, notIn: [''] } } }),
  ]);

  // Same rule as hrRecipientsDetailed: an employee-linked login receives at the
  // official (office) email; one with no office email is listed as missing.
  const roleRows = roles.map((r) => {
    let reachable = 0;
    const missingOfficeEmail: string[] = [];
    for (const u of r.users) {
      const e = u.employee;
      if (!e) reachable++;
      else if (e.deletedAt || !e.isActive) continue;
      else if (e.officeEmail?.trim()) reachable++;
      else missingOfficeEmail.push(`${e.firstName} ${e.lastName}`.trim());
    }
    return { id: r.id, name: r.name, users: r.users.length, reachable, missingOfficeEmail };
  });

  return NextResponse.json({
    schedule,
    roles: roleRows,
    // Employee mails go to the official (office) email only.
    officeEmail: { activeEmployees, withOfficeEmail },
    logs: logs.rows,
    mailConfigured,
    // Migration 20261111200000_attendance_mail not applied: the page shows defaults read-only.
    needsMigration: logs.missing,
  });
}

export async function PUT(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.attendance.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const parsed = scheduleSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return NextResponse.json({ error: first ? `${first.path.join('.')}: ${first.message}` : 'Validation failed' }, { status: 400 });
  }
  const data = {
    ...parsed.data,
    hrRoleIds: splitList(parsed.data.hrRoleIds).filter((x) => /^\d+$/.test(x)).join(',') || null,
    hrExtraEmails: splitList(parsed.data.hrExtraEmails).join(', ') || null,
    updatedByUserId: Number(request.headers.get('x-user-id')) || null,
  };

  // Role ids must belong to this company.
  const roleIds = splitList(data.hrRoleIds).map(Number);
  if (roleIds.length) {
    const found = await prisma.role.count({ where: { id: { in: roleIds }, companyId: scope.companyId } });
    if (found !== roleIds.length) return NextResponse.json({ error: 'Unknown role selected' }, { status: 400 });
  }

  try {
    const saved = await prisma.attendanceMailSchedule.upsert({
      where: { companyId: scope.companyId },
      create: { ...data, companyId: scope.companyId },
      update: data,
    });
    return NextResponse.json({ schedule: saved });
  } catch (err) {
    if (isTableMissing(err)) {
      return NextResponse.json({ error: 'This database needs the attendance-mail update first (migration 20261111200000_attendance_mail).' }, { status: 503 });
    }
    throw err;
  }
}
