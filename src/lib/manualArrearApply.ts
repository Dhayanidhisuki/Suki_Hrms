/**
 * Pushes an APPROVED ManualArrear into a target PayrollRun as one ad-hoc
 * PayrollLineComponent — same mechanism as src/lib/arrearApply.ts and
 * src/lib/bonusApply.ts.
 *
 * The amount is added to the line's totals and net as a difference. Re-summing
 * only the ad-hoc rows would drop the automatic and recurring amounts that
 * payrollCalculation.ts also keeps in otherEarningsTotal/otherDeductionsTotal.
 */

import { prisma } from './prisma';
import { checkPayrollRunEditable } from './payrollGuard';

const ALREADY_PROCESSED =
  "This employee's salary is already processed in the target run — apply the arrear to a later run.";

export async function applyManualArrearToPayroll(manualArrearId: number, payrollRunId: number) {
  const arrear = await prisma.manualArrear.findUniqueOrThrow({ where: { id: manualArrearId } });

  if (arrear.status !== 'APPROVED') {
    throw new Error(`Arrear must be APPROVED (current: ${arrear.status})`);
  }

  const guardErr = await checkPayrollRunEditable(payrollRunId);
  if (guardErr) {
    const body = await guardErr.json();
    throw new Error(body.error ?? 'Target payroll run is not editable.');
  }

  const line = await prisma.payrollLine.findUnique({
    where: { payrollRunId_employeeId: { payrollRunId, employeeId: arrear.employeeId } },
    select: { id: true, status: true },
  });
  if (!line) {
    throw new Error('This employee has no payroll line in the target run — calculate that run first.');
  }
  if (line.status === 'PROCESSED') throw new Error(ALREADY_PROCESSED);

  const isEarning = arrear.amountType === 'EARNING';
  const code = isEarning ? 'MANUAL_ARREAR_EARN' : 'MANUAL_ARREAR_DED';
  const amount = arrear.amount;

  return prisma.$transaction(async (tx) => {
    // Claim the arrear first, so a double click cannot pay it twice.
    const claimed = await tx.manualArrear.updateMany({
      where: { id: arrear.id, status: 'APPROVED' },
      data: { status: 'APPLIED', appliedPayrollRunId: payrollRunId, appliedAt: new Date() },
    });
    if (claimed.count !== 1) throw new Error('This arrear has already been applied to payroll.');

    const component =
      (await tx.salaryComponent.findUnique({
        where: { companyId_code: { companyId: arrear.companyId, code } },
      })) ??
      (await tx.salaryComponent.create({
        data: {
          companyId: arrear.companyId,
          code,
          name: isEarning ? 'Manual Arrear (Earning)' : 'Manual Arrear (Deduction)',
          type: isEarning ? 'earning' : 'deduction',
        },
      }));

    // Re-checks the line status, in case it was processed after the read above.
    const changed = await tx.payrollLine.updateMany({
      where: { id: line.id, status: { not: 'PROCESSED' } },
      data: isEarning
        ? { otherEarningsTotal: { increment: amount }, netSalary: { increment: amount } }
        : { otherDeductionsTotal: { increment: amount }, netSalary: { decrement: amount } },
    });
    if (changed.count !== 1) throw new Error(ALREADY_PROCESSED);

    await tx.payrollLineComponent.create({
      data: { payrollLineId: line.id, salaryComponentId: component.id, amount, isAdhoc: true },
    });

    return tx.manualArrear.findUniqueOrThrow({ where: { id: arrear.id } });
  });
}
