/**
 * PATCH  /api/employees/[id]/salary/[revisionId] — edit one salary revision
 *        (Effective From, FY, gross, components, and the CTC figures that go
 *        with it). Moves the previous revision's Effective To with it.
 * DELETE /api/employees/[id]/salary/[revisionId] — delete one revision; the
 *        previous revision takes over its period.
 *
 * Both need a reason, refuse revisions inside a paid payroll month, and log
 * old/new values to the employee's Activity — see src/lib/salaryRevisionEdit.ts.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkEmployeePermission } from '@/lib/rbac-employee';
import { salaryRevisionEditSchema, salaryRevisionDeleteSchema } from '@/lib/validations/employee';
import { editSalaryRevision, deleteSalaryRevision, SalaryEditError } from '@/lib/salaryRevisionEdit';

type Params = { params: Promise<{ id: string; revisionId: string }> };

async function resolve(request: NextRequest, params: Params['params']) {
  const permErr = await checkEmployeePermission(request);
  if (permErr) return { error: permErr };
  const { id, revisionId } = await params;
  const employeeId = parseInt(id);
  const revId = parseInt(revisionId);
  if (!employeeId || !revId) return { error: NextResponse.json({ error: 'Not found' }, { status: 404 }) };

  const employee = await prisma.employee.findFirst({ where: { id: employeeId, deletedAt: null }, select: { id: true, companyId: true } });
  if (!employee) return { error: NextResponse.json({ error: 'Employee not found' }, { status: 404 }) };
  return { employee, revId, performedByUserId: Number(request.headers.get('x-user-id')) || null };
}

function fail(err: unknown) {
  if (err instanceof SalaryEditError) return NextResponse.json({ error: err.message }, { status: err.status });
  const message = err instanceof Error ? err.message : String(err);
  if (message.includes('Overlap detected')) {
    return NextResponse.json({ error: 'This change would overlap another revision\'s dates.' }, { status: 409 });
  }
  throw err;
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const r = await resolve(request, params);
  if ('error' in r) return r.error;
  const { employee, revId, performedByUserId } = r;

  const parsed = salaryRevisionEditSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const { components, ctc, reason, ...fields } = parsed.data;

  const ids = new Set([...components.map((c) => c.salaryComponentId), ...(ctc?.components ?? []).map((c) => c.salaryComponentId)]);
  if (ids.size > 0) {
    const valid = await prisma.salaryComponent.count({ where: { id: { in: [...ids] }, companyId: employee.companyId } });
    if (valid !== ids.size) {
      return NextResponse.json({ error: 'One or more salary components do not belong to this employee\'s company.' }, { status: 400 });
    }
  }

  try {
    const updated = await prisma.$transaction((tx) =>
      editSalaryRevision(tx, {
        employeeId: employee.id,
        revisionId: revId,
        effectiveFrom: fields.effectiveFrom,
        financialYear: fields.financialYear,
        grossSalary: fields.grossSalary,
        netSalary: fields.netSalary,
        components,
        ctc,
        reason,
        performedByUserId,
      })
    );
    return NextResponse.json(updated);
  } catch (err) {
    return fail(err);
  }
}

export async function DELETE(request: NextRequest, { params }: Params) {
  const r = await resolve(request, params);
  if ('error' in r) return r.error;
  const { employee, revId, performedByUserId } = r;

  const parsed = salaryRevisionDeleteSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Enter a reason for deleting' }, { status: 400 });
  }

  try {
    await prisma.$transaction((tx) => deleteSalaryRevision(tx, { employeeId: employee.id, revisionId: revId, reason: parsed.data.reason, performedByUserId }));
    return NextResponse.json({ message: 'Deleted' });
  } catch (err) {
    return fail(err);
  }
}
