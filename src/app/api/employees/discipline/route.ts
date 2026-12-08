/**
 * Discipline register (2026-12-08).
 * GET  ?employeeId=&status=&from=&to= → incidents with employee name / code and linked letter
 * POST { employeeId, incidentDate, incidentType, severity, description, actionTaken?, letterId? }
 * Counted in the appraisal's Attendance & Conduct part — see src/lib/performance/attendanceConduct.ts.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { incidentCreateSchema, toDateOnly } from '@/lib/discipline/incident';
import { safeErrorMessage } from '@/lib/safeError';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'employee.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const sp = request.nextUrl.searchParams;
  const employeeId = Number(sp.get('employeeId')) || null;
  const status = sp.get('status');
  const from = sp.get('from');
  const to = sp.get('to');
  try {
    const rows = await prisma.disciplineIncident.findMany({
      where: {
        companyId: scope.companyId, deletedAt: null,
        ...(employeeId ? { employeeId } : {}),
        ...(status ? { status } : {}),
        ...(from || to ? { incidentDate: { ...(from ? { gte: toDateOnly(from) } : {}), ...(to ? { lte: toDateOnly(to) } : {}) } } : {}),
      },
      orderBy: [{ incidentDate: 'desc' }, { id: 'desc' }],
      take: 1000,
    });
    const emps = rows.length
      ? await prisma.employee.findMany({
          where: { companyId: scope.companyId, id: { in: [...new Set(rows.map((r) => r.employeeId))] } },
          select: { id: true, firstName: true, lastName: true, employeeCode: true, oldEmployeeCode: true },
        })
      : [];
    const letterIds = rows.map((r) => r.letterId).filter((x): x is number => x != null);
    const letters = letterIds.length
      ? await prisma.generatedHrLetter.findMany({ where: { companyId: scope.companyId, id: { in: letterIds } }, select: { id: true, referenceNo: true, letterType: true } })
      : [];
    const emp = new Map(emps.map((e) => [e.id, e]));
    const letter = new Map(letters.map((l) => [l.id, l]));
    return NextResponse.json({
      data: rows.map((r) => {
        const e = emp.get(r.employeeId);
        return {
          ...r,
          employee: e ? { id: e.id, firstName: e.firstName, lastName: e.lastName, employeeCode: e.employeeCode, oldEmployeeCode: e.oldEmployeeCode } : null,
          letter: r.letterId ? letter.get(r.letterId) ?? null : null,
        };
      }),
    });
  } catch (err) {
    console.error('[discipline] GET failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not load the discipline register') }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'employee.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const parsed = incidentCreateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Validation failed' }, { status: 400 });
  const d = parsed.data;
  try {
    const employee = await prisma.employee.findFirst({ where: { id: d.employeeId, companyId: scope.companyId }, select: { id: true } });
    if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });
    if (d.letterId) {
      const l = await prisma.generatedHrLetter.findFirst({ where: { id: d.letterId, companyId: scope.companyId, employeeId: d.employeeId }, select: { id: true } });
      if (!l) return NextResponse.json({ error: 'That letter was not issued to this employee' }, { status: 400 });
    }
    const userId = Number(request.headers.get('x-user-id')) || null;
    const created = await prisma.disciplineIncident.create({
      data: {
        companyId: scope.companyId, employeeId: d.employeeId, incidentDate: toDateOnly(d.incidentDate),
        incidentType: d.incidentType, severity: d.severity, description: d.description,
        actionTaken: d.actionTaken, letterId: d.letterId ?? null, createdByUserId: userId,
      },
    });
    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    console.error('[discipline] POST failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not save the incident') }, { status: 500 });
  }
}
