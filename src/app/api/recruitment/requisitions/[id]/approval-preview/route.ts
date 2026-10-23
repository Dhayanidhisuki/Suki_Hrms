/**
 * GET /api/recruitment/requisitions/:id/approval-preview
 * Who a requisition would go to if it were submitted now — the Recruitment
 * Approval Matrix levels for its department / designation / type / salary, or
 * the general approver pool when no rule matches. Writes nothing.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveSteps } from '@/lib/recruitment/approval-chain';
import { GENERAL_APPROVER_LABEL, resolveApprovers } from '@/lib/recruitment/approval-notify';

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const req = await prisma.manpowerRequisition.findFirst({ where: { id: parseInt(id), deletedAt: null } });
  if (!req) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const steps = await resolveSteps('Recruitment', {
    departmentId: req.departmentId,
    designationId: req.designationId,
    employmentType: req.employmentType,
    amount: req.maxSalary != null ? Number(req.maxSalary) : req.minSalary != null ? Number(req.minSalary) : null,
  });

  const levels = steps.length
    ? await Promise.all(
        steps.map(async (s) => {
          const who = await resolveApprovers(s, { companyId: req.companyId, excludeUserId: req.raisedByUserId });
          return { level: s.approvalLevel, mandatory: s.mandatory, approver: who.label, general: who.general, people: who.people.map((p) => p.name) };
        }),
      )
    : [];

  if (levels.length) return NextResponse.json({ fallback: false, levels });

  const who = await resolveApprovers({ approverType: 'Role', approverId: null }, { companyId: req.companyId, excludeUserId: req.raisedByUserId });
  return NextResponse.json({
    fallback: true,
    levels: [{ level: 1, mandatory: true, approver: GENERAL_APPROVER_LABEL, general: true, people: who.people.map((p) => p.name) }],
  });
}
