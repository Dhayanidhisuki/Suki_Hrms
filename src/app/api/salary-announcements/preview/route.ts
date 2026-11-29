/**
 * GET /api/salary-announcements/preview?revisionId=&doc=INCREMENT_LETTER|CTC_BREAKUP
 * The document as it would be issued for this salary revision — nothing is
 * issued or saved (Announce dialog preview). Permission: employee.salary.view.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { ctcBreakupData } from '@/lib/ctcBreakup';
import { generateCtcBreakupPdf } from '@/lib/payroll/ctc-breakup-pdf';
import { previewIncrementLetter } from '@/lib/salaryAnnounce';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'employee.salary.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const revisionId = Number(request.nextUrl.searchParams.get('revisionId'));
  const doc = request.nextUrl.searchParams.get('doc');
  if (!revisionId) return NextResponse.json({ error: 'revisionId is required' }, { status: 400 });

  let pdf: Uint8Array | { error: string };
  if (doc === 'INCREMENT_LETTER') {
    pdf = await previewIncrementLetter(scope.companyId, revisionId);
  } else if (doc === 'CTC_BREAKUP') {
    const rev = await prisma.employeeSalaryRevision.findFirst({ where: { id: revisionId, employee: { companyId: scope.companyId, deletedAt: null } }, select: { employeeId: true } });
    if (!rev) return NextResponse.json({ error: 'Salary revision not found' }, { status: 404 });
    const data = await ctcBreakupData(rev.employeeId, revisionId);
    pdf = 'error' in data ? { error: data.error ?? 'Not found' } : await generateCtcBreakupPdf(data.fields);
  } else {
    return NextResponse.json({ error: 'doc must be INCREMENT_LETTER or CTC_BREAKUP' }, { status: 400 });
  }
  if ('error' in pdf) return NextResponse.json({ error: pdf.error }, { status: 404 });
  return new NextResponse(Buffer.from(pdf), { headers: { 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store' } });
}
