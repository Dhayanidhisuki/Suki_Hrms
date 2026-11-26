/**
 * Creates one salary revision request — the body of POST /api/payroll/revisions,
 * pulled out so the bulk upload (POST /api/payroll/revisions/bulk) creates each
 * row exactly the way Add Revision does. The caller checks the permission and,
 * when submitting, that the Salary Revision approval flow is not on hold.
 */

import type { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { revisionSubmitState } from '@/lib/salaryRevisionChain';
import { findEmployeeInCompany } from '@/lib/companyScope';
import type { createSalaryRevisionRequestSchema } from '@/lib/validations/payroll';
import { revisionFigures } from './revisionSplit';

export type CreateRevisionInput = z.infer<typeof createSalaryRevisionRequestSchema>;

export type CreateRevisionResult =
  | { ok: true; created: Awaited<ReturnType<typeof createRow>> }
  | { ok: false; error: string; status: number };

function createRow(data: Parameters<typeof prisma.salaryRevisionRequest.create>[0]['data']) {
  return prisma.salaryRevisionRequest.create({ data, include: { components: true } });
}

export async function createRevisionRequest(
  companyId: number,
  performedByUserId: number | null,
  data: CreateRevisionInput,
): Promise<CreateRevisionResult> {
  const employee = await findEmployeeInCompany(data.employeeId, companyId);
  if (!employee) return { ok: false, error: 'Employee not found', status: 404 };
  const submitState = data.submit ? await revisionSubmitState(companyId, data.employeeId) : null;

  const currentRevision = await prisma.employeeSalaryRevision.findFirst({
    where: { employeeId: data.employeeId, effectiveTo: null },
    include: { components: true },
  });
  if (!currentRevision) {
    return { ok: false, error: 'This employee has no current salary structure to revise.', status: 400 };
  }
  const currentGross = Number(currentRevision.grossSalary);

  const typed =
    data.revisionMethod === 'PERCENTAGE' ? data.incrementPercent! : data.revisionMethod === 'FIXED_AMOUNT' ? data.incrementAmount! : data.revisedGross!;
  const { incrementPercent, incrementAmount, revisedGross } = revisionFigures(data.revisionMethod, typed, currentGross);

  if (data.components.length > 0) {
    const validCount = await prisma.salaryComponent.count({
      where: { id: { in: data.components.map((c) => c.salaryComponentId) }, companyId },
    });
    if (validCount !== new Set(data.components.map((c) => c.salaryComponentId)).size) {
      return { ok: false, error: 'One or more salary components do not belong to this company.', status: 400 };
    }
  }

  // When the client didn't provide component-level revisions, auto-fill
  // using the company's active GrossSplitRule rows (Masters > Gross Split
  // Rules). Each rule's percentOfGross is applied to revisedGross to
  // derive the revised component amount. The client can still override
  // individual components by passing them explicitly.
  const currentByComponent = new Map(currentRevision.components.map((c) => [c.salaryComponentId, Number(c.amount)]));
  let componentsToCreate = data.components.map((c) => ({
    salaryComponentId: c.salaryComponentId,
    currentAmount: currentByComponent.get(c.salaryComponentId) ?? 0,
    revisedAmount: c.revisedAmount,
  }));
  if (data.components.length > 0) {
    // The earnings must make up the revised gross: payroll pays the components.
    // Components outside gross (CTC-only, e.g. performance incentive) don't count.
    const inGross = new Set(
      (
        await prisma.salaryComponent.findMany({
          where: { id: { in: data.components.map((c) => c.salaryComponentId) }, type: 'earning', includeInGross: true, grossTier: { not: 'NON_PAYROLL' } },
          select: { id: true },
        })
      ).map((c) => c.id),
    );
    const total = data.components.reduce((sum, c) => sum + (inGross.has(c.salaryComponentId) ? c.revisedAmount : 0), 0);
    if (inGross.size > 0 && Math.abs(total - revisedGross) > 1) {
      return { ok: false, error: `The earnings add up to ₹${total}, the revised gross is ₹${revisedGross}. They must be equal.`, status: 400 };
    }
  }
  if (data.components.length === 0) {
    const splitRules = await prisma.grossSplitRule.findMany({
      where: { companyId, isActive: true, percentOfGross: { gt: 0 } },
      include: { salaryComponent: { select: { id: true, type: true } } },
    });
    componentsToCreate = splitRules.map((rule) => ({
      salaryComponentId: rule.salaryComponentId,
      currentAmount: currentByComponent.get(rule.salaryComponentId) ?? 0,
      revisedAmount: Math.round(revisedGross * (Number(rule.percentOfGross) / 100)),
    }));
    // Rounding leaves a rupee or two: the largest takes it.
    const gap = revisedGross - componentsToCreate.reduce((sum, c) => sum + c.revisedAmount, 0);
    if (gap !== 0 && componentsToCreate.length > 0 && Math.abs(gap) <= componentsToCreate.length) {
      componentsToCreate.reduce((m, c) => (c.revisedAmount > m.revisedAmount ? c : m)).revisedAmount += gap;
    }
  }

  const created = await createRow({
    companyId,
    employeeId: data.employeeId,
    revisionType: data.revisionType,
    revisionMethod: data.revisionMethod,
    currentGross,
    incrementPercent,
    incrementAmount,
    revisedGross,
    effectiveFrom: data.effectiveFrom,
    remarks: data.remarks ?? null,
    status: submitState?.status ?? 'DRAFT',
    approvalStage: submitState?.approvalStage ?? null,
    createdByUserId: performedByUserId,
    components: { create: componentsToCreate },
  });
  return { ok: true, created };
}
