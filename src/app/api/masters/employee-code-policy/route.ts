/**
 * GET /api/masters/employee-code-policy — the company's Emp ID numbering
 *     (empId) and the Reference ID series kept in the background.
 *     With ?prefix=&width=&next=, only the Emp ID those would give next.
 * PUT /api/masters/employee-code-policy — { empId: { auto, prefix, width, next } },
 *     or the Reference ID prefix / width / nextSequence (BRD 01 §7).
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { employeeCodePolicySchema, empIdPolicySchema } from '@/lib/validations/employee-master';
import { getOrCreateCodePolicy, peekNextEmployeeCode, updateCodePolicy } from '@/lib/employee/codePolicy';
import { getEmpIdPolicy, previewEmpId, saveEmpIdPolicy } from '@/lib/employee/empIdPolicy';
import { audit } from '@/lib/platform/audit/service';
import { safeErrorMessage } from '@/lib/safeError';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'masters.org.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  // ?prefix=&width=&next= — what those values would give, for the page while they are edited.
  const sp = request.nextUrl.searchParams;
  if (sp.has('next')) {
    const series = empIdPolicySchema.safeParse({ auto: true, prefix: sp.get('prefix') ?? '', width: Number(sp.get('width')), next: Number(sp.get('next')) });
    if (!series.success) return NextResponse.json({ error: series.error.issues[0]?.message ?? 'Validation failed' }, { status: 400 });
    return NextResponse.json({ nextEmpId: await previewEmpId(scope.companyId, series.data) });
  }

  const policy = await getOrCreateCodePolicy(scope.companyId);
  const nextCode = await peekNextEmployeeCode(scope.companyId);
  return NextResponse.json({ ...policy, nextCode, empId: await getEmpIdPolicy(scope.companyId) });
}

export async function PUT(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'masters.org.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const body = await request.json().catch(() => null);

  // { empId: … } — the Emp ID numbering (what the Employee ID page saves).
  if (body && typeof body === 'object' && 'empId' in body) {
    const emp = empIdPolicySchema.safeParse(body.empId);
    if (!emp.success) {
      return NextResponse.json({ error: emp.error.issues[0]?.message ?? 'Validation failed', details: emp.error.flatten() }, { status: 400 });
    }
    const was = await getEmpIdPolicy(scope.companyId);
    await saveEmpIdPolicy(scope.companyId, emp.data);
    const now = await getEmpIdPolicy(scope.companyId);
    const policy = await getOrCreateCodePolicy(scope.companyId);
    await audit({
      companyId: scope.companyId,
      entityType: 'EmployeeCodePolicy',
      entityId: policy.id,
      action: 'UPDATE',
      actor: { userId: Number(request.headers.get('x-user-id')) || null },
      before: { auto: was.auto, prefix: was.prefix, width: was.width, next: was.next },
      after: { auto: now.auto, prefix: now.prefix, width: now.width, next: now.next },
    });
    return NextResponse.json({ ...policy, empId: now });
  }

  const parsed = employeeCodePolicySchema.partial().safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const before = await getOrCreateCodePolicy(scope.companyId);
  let after;
  try {
    after = await updateCodePolicy(scope.companyId, parsed.data);
  } catch (err) {
    return NextResponse.json({ error: safeErrorMessage(err, 'Update failed') }, { status: 400 });
  }

  await audit({
    companyId: scope.companyId,
    entityType: 'EmployeeCodePolicy',
    entityId: after.id,
    action: 'UPDATE',
    actor: { userId: Number(request.headers.get('x-user-id')) || null },
    before: { prefix: before.prefix, width: before.width, nextSequence: before.nextSequence },
    after: { prefix: after.prefix, width: after.width, nextSequence: after.nextSequence },
  });

  const nextCode = await peekNextEmployeeCode(scope.companyId);
  return NextResponse.json({ ...after, nextCode });
}
