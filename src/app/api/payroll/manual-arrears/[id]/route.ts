/**
 * PATCH  /api/payroll/manual-arrears/[id] — edit an arrear.
 * DELETE /api/payroll/manual-arrears/[id] — delete an arrear.
 *
 * PENDING / APPROVED / REJECTED arrears are plain record changes (a REJECTED
 * one can be deleted, not edited). An APPLIED arrear is also corrected inside
 * its payroll run — the ad-hoc PayrollLineComponent plus the line's totals and
 * net, the reverse of src/lib/manualArrearApply.ts — and only while the run is
 * not APPROVED / LOCKED and the employee's line is not PROCESSED.
 *
 * Editing a PENDING or APPROVED arrear's amount, earning/deduction, type or
 * period sends it back to the first approver (Masters > Approval Chain) as
 * PENDING; earlier approvals stop counting and the editor may not approve it.
 * A description-only edit keeps its approval.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { checkPayrollRunEditable } from '@/lib/payrollGuard';
import { chainStart } from '@/lib/approvalChainEngine';
import { ARREAR_FLOW, appendHistory, notifyApprovers } from '@/lib/manualArrearApproval';

const patchSchema = z.object({
  arrearType: z.enum(['ALLOWANCE', 'DEDUCTION_REVERSAL', 'ATTENDANCE', 'INCENTIVE', 'MANUAL']).optional(),
  amountType: z.enum(['EARNING', 'DEDUCTION']).optional(),
  amount: z.coerce.number().min(0.01).optional(),
  arrearYear: z.coerce.number().int().min(2000).max(2100).optional(),
  arrearMonth: z.coerce.number().int().min(1).max(12).optional(),
  description: z.string().max(500).optional().nullable(),
});

type AmountType = 'EARNING' | 'DEDUCTION';
const CODE: Record<AmountType, string> = { EARNING: 'MANUAL_ARREAR_EARN', DEDUCTION: 'MANUAL_ARREAR_DED' };
const PROCESSED_MSG = "This employee's salary is already processed in that run — the arrear can no longer be changed.";

class Refused extends Error {
  constructor(message: string, public status = 409) { super(message); }
}

async function load(request: NextRequest, id: string) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.manage');
  if (permErr) return { error: permErr };
  const scope = getCompanyId(request);
  if ('error' in scope) return { error: scope.error };
  const arrear = await prisma.manualArrear.findFirst({ where: { id: parseInt(id), companyId: scope.companyId } });
  if (!arrear) return { error: NextResponse.json({ error: 'Arrear not found' }, { status: 404 }) };
  return { arrear, companyId: scope.companyId };
}

/**
 * Inside a transaction: finds the payroll line and the ad-hoc row the apply
 * created (not linked by id — matched on component + amount), and refuses a
 * PROCESSED line.
 */
async function findAppliedEntry(
  tx: Prisma.TransactionClient,
  companyId: number,
  payrollRunId: number,
  employeeId: number,
  amountType: AmountType,
  amount: Prisma.Decimal,
) {
  const line = await tx.payrollLine.findUnique({
    where: { payrollRunId_employeeId: { payrollRunId, employeeId } },
    select: { id: true, status: true },
  });
  if (!line) throw new Refused('Employee has no payroll line in the applied run', 404);
  if (line.status === 'PROCESSED') throw new Refused(PROCESSED_MSG);
  const comp = await tx.salaryComponent.findUnique({ where: { companyId_code: { companyId, code: CODE[amountType] } } });
  const row = comp && await tx.payrollLineComponent.findFirst({
    where: { payrollLineId: line.id, salaryComponentId: comp.id, isAdhoc: true, amount },
    orderBy: { id: 'desc' },
  });
  if (!row) throw new Refused('The applied payroll entry was changed or removed in the run; change it there instead.');
  return { lineId: line.id, rowId: row.id };
}

/** Line totals + net change for adding (sign 1) or removing (sign -1) an amount. */
function lineDelta(type: AmountType, amount: number, sign: 1 | -1): Prisma.PayrollLineUpdateManyMutationInput {
  const v = amount * sign;
  return type === 'EARNING'
    ? { otherEarningsTotal: { increment: v }, netSalary: { increment: v } }
    : { otherDeductionsTotal: { increment: v }, netSalary: { decrement: v } };
}

/** Updates a line unless it got PROCESSED meanwhile. */
async function changeLine(tx: Prisma.TransactionClient, lineId: number, data: Prisma.PayrollLineUpdateManyMutationInput) {
  const changed = await tx.payrollLine.updateMany({ where: { id: lineId, status: { not: 'PROCESSED' } }, data });
  if (changed.count !== 1) throw new Refused(PROCESSED_MSG);
}

function refusedResponse(err: unknown) {
  if (err instanceof Refused) return NextResponse.json({ error: err.message }, { status: err.status });
  throw err;
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const loaded = await load(request, (await params).id);
  if ('error' in loaded) return loaded.error;
  const { arrear, companyId } = loaded;

  if (arrear.status === 'REJECTED') {
    return NextResponse.json({ error: 'A rejected arrear cannot be edited' }, { status: 409 });
  }

  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const input = parsed.data;
  const data = {
    ...(input.arrearType !== undefined && { arrearType: input.arrearType }),
    ...(input.amountType !== undefined && { amountType: input.amountType }),
    ...(input.amount !== undefined && { amount: input.amount }),
    ...(input.arrearYear !== undefined && { arrearYear: input.arrearYear }),
    ...(input.arrearMonth !== undefined && { arrearMonth: input.arrearMonth }),
    ...(input.description !== undefined && { description: input.description }),
  };

  const runId = arrear.status === 'APPLIED' ? arrear.appliedPayrollRunId : null;
  if (runId == null) {
    const needsApproval =
      (data.amount !== undefined && data.amount !== Number(arrear.amount)) ||
      (data.amountType !== undefined && data.amountType !== arrear.amountType) ||
      (data.arrearType !== undefined && data.arrearType !== arrear.arrearType) ||
      (data.arrearYear !== undefined && data.arrearYear !== arrear.arrearYear) ||
      (data.arrearMonth !== undefined && data.arrearMonth !== arrear.arrearMonth);
    if (!needsApproval) {
      return NextResponse.json(await prisma.manualArrear.update({ where: { id: arrear.id }, data }));
    }
    const userId = Number(request.headers.get('x-user-id')) || null;
    const start = await chainStart(companyId, ARREAR_FLOW, arrear.employeeId);
    // Only if nobody approved / rejected / applied it in between.
    const changed = await prisma.manualArrear.updateMany({
      where: { id: arrear.id, status: arrear.status, approvalStage: arrear.approvalStage },
      data: {
        ...data,
        status: 'PENDING',
        approvalStage: start?.stage ?? null,
        approvedByUserId: null,
        approvedAt: null,
        approvalHistory: appendHistory(arrear.approvalHistory, 'edited', userId),
      },
    });
    if (changed.count !== 1) {
      return NextResponse.json({ error: 'This arrear was just changed by someone else — refresh.' }, { status: 409 });
    }
    const updated = await prisma.manualArrear.findUniqueOrThrow({ where: { id: arrear.id } });
    await notifyApprovers(companyId, updated);
    return NextResponse.json({ ...updated, sentForApproval: true });
  }

  const editableErr = await checkPayrollRunEditable(runId);
  if (editableErr) return editableErr;

  const oldType = arrear.amountType as AmountType;
  const oldAmount = Number(arrear.amount);
  const newType = input.amountType ?? oldType;
  const newAmount = input.amount ?? oldAmount;

  try {
    const updated = await prisma.$transaction(async (tx) => {
      if (newType !== oldType || newAmount !== oldAmount) {
        const { lineId, rowId } = await findAppliedEntry(tx, companyId, runId, arrear.employeeId, oldType, arrear.amount);
        const comp =
          (await tx.salaryComponent.findUnique({ where: { companyId_code: { companyId, code: CODE[newType] } } })) ??
          (await tx.salaryComponent.create({
            data: {
              companyId,
              code: CODE[newType],
              name: newType === 'EARNING' ? 'Manual Arrear (Earning)' : 'Manual Arrear (Deduction)',
              type: newType === 'EARNING' ? 'earning' : 'deduction',
            },
          }));
        await changeLine(tx, lineId, lineDelta(oldType, oldAmount, -1));
        await changeLine(tx, lineId, lineDelta(newType, newAmount, 1));
        await tx.payrollLineComponent.update({ where: { id: rowId }, data: { salaryComponentId: comp.id, amount: newAmount } });
      }
      return tx.manualArrear.update({ where: { id: arrear.id }, data });
    });
    return NextResponse.json(updated);
  } catch (err) {
    return refusedResponse(err);
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const loaded = await load(request, (await params).id);
  if ('error' in loaded) return loaded.error;
  const { arrear, companyId } = loaded;

  const runId = arrear.status === 'APPLIED' ? arrear.appliedPayrollRunId : null;
  if (runId == null) {
    await prisma.manualArrear.delete({ where: { id: arrear.id } });
    return NextResponse.json({ ok: true });
  }

  const editableErr = await checkPayrollRunEditable(runId);
  if (editableErr) return editableErr;

  const type = arrear.amountType as AmountType;
  try {
    await prisma.$transaction(async (tx) => {
      const { lineId, rowId } = await findAppliedEntry(tx, companyId, runId, arrear.employeeId, type, arrear.amount);
      await changeLine(tx, lineId, lineDelta(type, Number(arrear.amount), -1));
      await tx.payrollLineComponent.delete({ where: { id: rowId } });
      await tx.manualArrear.delete({ where: { id: arrear.id } });
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return refusedResponse(err);
  }
}
