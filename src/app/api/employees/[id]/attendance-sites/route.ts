/**
 * GET /api/employees/[id]/attendance-sites — the Sites this employee may punch
 *     in / out from on the web ({ siteId, name, latitude, longitude, radiusMeters }[]).
 *     None = no location check. Also { punchAnywhere } — when true the web punch
 *     skips the location check even with sites assigned (2026-11-23).
 * PUT /api/employees/[id]/attendance-sites  { siteIds: number[], punchAnywhere?: boolean } —
 *     replace the list. Only active sites of the employee's own company are accepted.
 *     punchAnywhere left out = unchanged.
 *
 * The web punch (api/ess/attendance/punch-in|out) enforces it via
 * checkPunchGeofence in src/lib/attendancePunch.ts.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkEmployeePermission } from '@/lib/rbac-employee';

const bodySchema = z.object({
  siteIds: z.array(z.number().int().positive()).max(50),
  punchAnywhere: z.boolean().optional(),
});

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkEmployeePermission(request);
  if (permErr) return permErr;
  const { id } = await params;
  const [rows, employee] = await Promise.all([
    prisma.employeeAttendanceSite.findMany({
      where: { employeeId: parseInt(id) },
      select: { site: { select: { id: true, name: true, latitude: true, longitude: true, radiusMeters: true, isActive: true } } },
      orderBy: { id: 'asc' },
    }),
    prisma.employee.findUnique({ where: { id: parseInt(id) }, select: { webPunchAnywhere: true } }),
  ]);
  return NextResponse.json({
    punchAnywhere: employee?.webPunchAnywhere ?? false,
    data: rows.map(({ site }) => ({
      siteId: site.id,
      name: site.name,
      latitude: site.latitude != null ? Number(site.latitude) : null,
      longitude: site.longitude != null ? Number(site.longitude) : null,
      radiusMeters: site.radiusMeters,
      isActive: site.isActive,
    })),
  });
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkEmployeePermission(request);
  if (permErr) return permErr;
  const { id } = await params;
  const employeeId = parseInt(id);
  const userId = Number(request.headers.get('x-user-id')) || null;

  const employee = await prisma.employee.findFirst({ where: { id: employeeId, deletedAt: null }, select: { companyId: true } });
  if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const siteIds = [...new Set(parsed.data.siteIds)];
  if (siteIds.length > 0) {
    const valid = await prisma.site.count({ where: { id: { in: siteIds }, companyId: employee.companyId, isActive: true, deletedAt: null } });
    if (valid !== siteIds.length) {
      return NextResponse.json({ error: "One or more sites aren't active sites of this company." }, { status: 400 });
    }
  }

  await prisma.$transaction([
    prisma.employeeAttendanceSite.deleteMany({ where: { employeeId, siteId: { notIn: siteIds } } }),
    ...siteIds.map((siteId) =>
      prisma.employeeAttendanceSite.upsert({
        where: { employeeId_siteId: { employeeId, siteId } },
        create: { employeeId, siteId, createdByUserId: userId },
        update: {},
      })
    ),
    ...(parsed.data.punchAnywhere === undefined
      ? []
      : [prisma.employee.update({ where: { id: employeeId }, data: { webPunchAnywhere: parsed.data.punchAnywhere } })]),
  ]);
  return NextResponse.json({ message: 'Saved', count: siteIds.length });
}
