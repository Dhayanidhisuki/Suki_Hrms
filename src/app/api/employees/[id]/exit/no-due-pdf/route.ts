/**
 * GET /api/employees/[id]/exit/no-due-pdf — the No Due / Clearance
 * certificate for a separated employee, built from the separation record and
 * its clearance checks. Uses the company's uploaded No Due template (Admin >
 * Document Templates) when there is one, else the built-in layout.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId, findEmployeeInCompany } from '@/lib/companyScope';
import { loadCompanyProfile } from '@/lib/company-profile';
import { generateNoDueFormPdf, type NoDueClearanceRow } from '@/lib/fnf/no-due-pdf';

const CHECKS: Record<string, { department: string; items: string }> = {
  MANAGER: { department: 'Manager / HOD', items: 'Handover of work, files, pending tasks' },
  IT: { department: 'IT Department', items: 'Laptop, ID card, email account, access cards' },
  FINANCE: { department: 'Finance / Accounts', items: 'Advance, loans, expense claims' },
  HR: { department: 'HR Department', items: 'Exit interview, documents, uniform' },
};
const ORDER = ['MANAGER', 'IT', 'FINANCE', 'HR'];

const dmy = (d: Date | null | undefined) =>
  d ? `${String(d.getUTCDate()).padStart(2, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${d.getUTCFullYear()}` : '';
const reasonLabel = (t: string) => t.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkSpecificPermission(request, 'employee.separation.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const employee = await findEmployeeInCompany(parseInt((await params).id), scope.companyId);
  if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });

  const exit = await prisma.exitInterview.findUnique({ where: { employeeId: employee.id } });
  if (!exit) return NextResponse.json({ error: 'No separation recorded' }, { status: 404 });
  const [emp, checks, profile] = await Promise.all([
    prisma.employee.findUnique({
      where: { id: employee.id },
      select: {
        firstName: true,
        lastName: true,
        oldEmployeeCode: true,
        employeeCode: true,
        jobInfos: { where: { effectiveTo: null }, take: 1, select: { joinDate: true, designation: { select: { name: true } }, department: { select: { name: true } } } },
      },
    }),
    prisma.exitClearanceCheck.findMany({ where: { exitInterviewId: exit.id } }),
    loadCompanyProfile(scope.companyId),
  ]);
  if (!emp) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });

  const job = emp.jobInfos[0];
  const clearances: NoDueClearanceRow[] = ORDER.map((code) => {
    const c = checks.find((r) => r.checkCode === code);
    return { code, ...CHECKS[code], status: c?.status === 'CLEARED' ? 'CLEARED' : 'PENDING', remark: c?.remark ?? null };
  });
  const lastDay = exit.approvedLastWorkingDay ?? exit.exitDate;

  const pdf = await generateNoDueFormPdf({
    companyId: scope.companyId,
    companyName: profile?.name ?? '',
    companyAddress: profile?.address ?? null,
    companyPhone: profile?.phone ?? null,
    companyEmail: profile?.email ?? null,
    referenceNo: `ND/${lastDay.getUTCFullYear()}/${String(exit.id).padStart(4, '0')}`,
    date: new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' }),
    employeeName: `${emp.firstName} ${emp.lastName}`.trim(),
    employeeCode: emp.oldEmployeeCode ?? emp.employeeCode,
    designation: job?.designation?.name ?? '',
    department: job?.department?.name ?? '',
    joinDate: dmy(job?.joinDate),
    lastWorkingDay: dmy(lastDay),
    reason: reasonLabel(exit.exitType),
    clearances,
  });
  const code = (emp.oldEmployeeCode ?? emp.employeeCode).replace(/[^\w-]/g, '');
  return new NextResponse(Buffer.from(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="No-Due-${code}.pdf"`,
      'Cache-Control': 'no-store',
    },
  });
}
