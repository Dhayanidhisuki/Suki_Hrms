/**
 * POST /api/payroll/runs/[id]/lines/zero-lom
 *
 * Waives the LOM (Loss of Minutes) deduction for every employee line in this
 * run — sets lomAmount to 0, backs it out of otherDeductionsTotal, and adds
 * it back to netSalary (the reverse of how calculatePayrollRun folds it in:
 * autoDeductionsTotal += lomAmount, netSalary = ... - totalDeductions).
 * Also drops the itemized LOM payslip line so the breakdown stays consistent
 * with the totals. Lines with lomAmount already 0 are left untouched.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;
  const runId = parseInt(id);

  const run = await prisma.payrollRun.findFirst({ where: { id: runId, companyId: scope.companyId } });
  if (!run) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (run.status === 'LOCKED' || run.status === 'POSTED') {
    return NextResponse.json({ error: `Run is ${run.status} — cannot modify lines` }, { status: 409 });
  }

  const lines = await prisma.payrollLine.findMany({
    where: { payrollRunId: runId, lomAmount: { gt: 0 } },
    select: { id: true, lomAmount: true, otherDeductionsTotal: true, netSalary: true },
  });

  if (lines.length === 0) {
    return NextResponse.json({ message: 'No lines had a LOM deduction', updated: 0 });
  }

  await prisma.$transaction([
    ...lines.map((l) =>
      prisma.payrollLine.update({
        where: { id: l.id },
        data: {
          lomAmount: 0,
          otherDeductionsTotal: Math.max(0, Number(l.otherDeductionsTotal) - Number(l.lomAmount)),
          netSalary: Number(l.netSalary) + Number(l.lomAmount),
        },
      })
    ),
    prisma.payrollLineComponent.deleteMany({
      where: {
        payrollLineId: { in: lines.map((l) => l.id) },
        isAdhoc: false,
        salaryComponent: { code: 'LOM' },
      },
    }),
  ]);

  return NextResponse.json({ message: `LOM removed for ${lines.length} employee(s)`, updated: lines.length });
}
