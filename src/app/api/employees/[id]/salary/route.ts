/**
 * GET  /api/employees/[id]/salary   — full salary revision history, newest
 *                                      first, each with its component breakdown
 * POST /api/employees/[id]/salary   — add a new revision effective from a
 *                                      given date. Closes whatever revision
 *                                      was current (effectiveTo = new row's
 *                                      effectiveFrom) so the two ranges meet
 *                                      but never overlap — tr_EmployeeSalaryRevision_no_overlap
 *                                      is the DB-level backstop if that logic
 *                                      is ever bypassed. Revisions are
 *                                      immutable history — no PUT/DELETE.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkEmployeePermission } from '@/lib/rbac-employee';
import { salaryRevisionSchema } from '@/lib/validations/employee';
import { logActivity } from '@/lib/activity-log';
import { applySalaryRevision } from '@/lib/salaryRevisioning';
import { lockedThroughFor, writeCtcForRevision } from '@/lib/salaryRevisionEdit';
import { buildDeductionContext } from '@/lib/salaryDeductionContext';
import { announcementsFor } from '@/lib/salaryAnnounce';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkEmployeePermission(request);
  if (permErr) return permErr;
  const { id } = await params;
  const employeeId = parseInt(id);

  const data = await prisma.employeeSalaryRevision.findMany({
      where: { employeeId },
      include: {
        components: { include: { salaryComponent: { select: { name: true, code: true, type: true, grossTier: true, includeInGross: true } } } },
        appliedFromRequest: { select: { id: true } },
      },
      orderBy: { effectiveFrom: 'desc' },
    });


  const deductionContext = await buildDeductionContext(employeeId);

  // Revisions starting on/before this day were used in a paid (LOCKED/POSTED)
  // payroll month — the tab shows them locked and edit/delete refuse them.
  const lockedThrough = await lockedThroughFor(prisma, employeeId);

  // Latest "Announce to employee" per revision (Salary Details table).
  const announcements = await announcementsFor(data.map((r) => r.id));

  return NextResponse.json({ data, deductionContext, lockedThrough: lockedThrough ? lockedThrough.toISOString().slice(0, 10) : null, announcements });
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkEmployeePermission(request);
  if (permErr) return permErr;
  const { id } = await params;
  const employeeId = parseInt(id);
  const performedByUserId = Number(request.headers.get('x-user-id')) || null;

  const employee = await prisma.employee.findFirst({ where: { id: employeeId, deletedAt: null }, select: { id: true, companyId: true } });
  if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });

  const parsed = salaryRevisionSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const { components, ctc, ...revisionFields } = parsed.data;

  if (components.length > 0) {
    const validCount = await prisma.salaryComponent.count({
      where: { id: { in: components.map((c) => c.salaryComponentId) }, companyId: employee.companyId },
    });
    if (validCount !== new Set(components.map((c) => c.salaryComponentId)).size) {
      return NextResponse.json({ error: 'One or more salary components do not belong to this employee\'s company.' }, { status: 400 });
    }
  }

  try {
    const created = await prisma.$transaction(async (tx) => {
      const revision = await applySalaryRevision(tx, {
        employeeId,
        financialYear: revisionFields.financialYear,
        grossSalary: revisionFields.grossSalary,
        netSalary: revisionFields.netSalary,
        effectiveFrom: revisionFields.effectiveFrom,
        components,
        performedByUserId,
      });
      // Salary Details tab sends the CTC figures with the revision, so the
      // CTC row is created with it instead of by a separate Refresh click.
      if (ctc) await writeCtcForRevision(tx, employeeId, revision.effectiveFrom, true, ctc);
      await logActivity(tx, {
        employeeId,
        activityType: 'salary_revised',
        module: 'salary',
        performedByUserId,
        newValue: { grossSalary: revisionFields.grossSalary, effectiveFrom: revisionFields.effectiveFrom },
        relatedRecordId: revision.id,
      });
      return revision;
    });

    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes('Overlap detected')) {
      return NextResponse.json({ error: 'This effective date overlaps an existing salary revision.' }, { status: 409 });
    }
    if (message.includes('must be effective after')) {
      return NextResponse.json({ error: message }, { status: 409 });
    }
    throw err;
  }
}
