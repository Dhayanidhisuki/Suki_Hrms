/**
 * Approvals waiting on the signed-in user — GET /api/recruitment/approvals?type=Requisition|InterviewOverride
 *
 * Lists only steps that are the ACTIVE step of their chain (the lowest level
 * still Pending) and that this user is allowed to decide, so the queue never
 * shows something the user would be refused.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getActor } from '@/lib/recruitment/interview-rules';
import { activeStep, canDecide, latestChain, type EntityType } from '@/lib/recruitment/approval-chain';

export async function GET(request: NextRequest) {
  const type = new URL(request.url).searchParams.get('type');
  const actor = await getActor(request);

  const pending = await prisma.recruitmentApproval.findMany({
    where: { status: 'Pending', ...(type ? { entityType: type } : {}) },
    orderBy: { createdAt: 'asc' },
  });

  // One candidate step per entity: the chain's active step.
  const seen = new Set<string>();
  const items = [];
  for (const p of pending) {
    const key = `${p.entityType}:${p.entityId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const chain = await latestChain(p.entityType as EntityType, p.entityId);
    const step = activeStep(chain);
    if (!step) continue;

    if (p.entityType === 'Requisition') {
      const r = await prisma.manpowerRequisition.findFirst({
        where: { id: p.entityId, deletedAt: null, status: 'Pending Approval' },
        include: { department: { select: { name: true } }, designation: { select: { name: true } }, raisedBy: { select: { email: true } } },
      });
      if (!r || !canDecide(step, actor, r.raisedByUserId)) continue;
      items.push({
        approvalId: step.id,
        entityType: 'Requisition',
        entityId: r.id,
        level: step.approvalLevel,
        of: chain.length,
        dueAt: step.dueAt,
        title: `${r.requisitionNo} — ${r.title}`,
        department: r.department.name,
        designation: r.designation.name,
        summary: `${r.vacancies} vacanc${r.vacancies === 1 ? 'y' : 'ies'} · ${r.recruitmentType}${r.maxSalary ? ` · up to ₹${Number(r.maxSalary).toLocaleString('en-IN')}` : ''}`,
        details: r.justification,
        requestedBy: r.raisedBy?.email ?? null,
        requestedAt: r.submittedAt,
      });
    } else if (p.entityType === 'Selection') {
      const o = await prisma.offerLetter.findFirst({
        where: { id: p.entityId, status: 'Draft' },
        include: {
          candidate: { select: { id: true, applicationNo: true, firstName: true, lastName: true, departmentId: true, designationId: true, department: { select: { name: true } }, designation: { select: { name: true } } } },
          createdBy: { select: { email: true } },
        },
      });
      if (!o || !canDecide(step, actor, o.createdById)) continue;
      const scores = await prisma.interviewEvaluationSummary.findMany({ where: { result: 'Pass', schedule: { candidateId: o.candidateId } }, select: { weightedScore: true } });
      const avg = scores.length ? scores.reduce((s, x) => s + Number(x.weightedScore), 0) / scores.length : null;
      items.push({
        approvalId: step.id,
        entityType: 'Selection',
        entityId: o.id,
        level: step.approvalLevel,
        of: chain.length,
        dueAt: step.dueAt,
        title: `${o.offerNo} — ${o.candidate.firstName} ${o.candidate.lastName}`,
        department: o.candidate.department?.name ?? '—',
        designation: o.candidate.designation?.name ?? '—',
        summary: `CTC ₹${Number(o.proposedSalary ?? 0).toLocaleString('en-IN')} · ${o.employmentType ?? '—'} · joining ${o.joiningDate ? new Date(o.joiningDate).toLocaleDateString('en-IN') : '—'}${avg != null ? ` · interview score ${avg.toFixed(1)}%` : ''} · documents verified`,
        details: o.remarks,
        requestedBy: o.createdBy?.email ?? null,
        requestedAt: o.createdAt,
      });
    } else if (p.entityType === 'InterviewOverride') {
      const s = await prisma.interviewEvaluationSummary.findFirst({
        where: { id: p.entityId, overrideStatus: 'Pending' },
        include: {
          schedule: {
            include: {
              candidate: { select: { applicationNo: true, firstName: true, lastName: true, department: { select: { name: true } }, designation: { select: { name: true } } } },
              interviewLevel: { select: { levelName: true } },
            },
          },
        },
      });
      if (!s || !canDecide(step, actor, s.overrideRequestedByUserId)) continue;
      const c = s.schedule.candidate;
      items.push({
        approvalId: step.id,
        entityType: 'InterviewOverride',
        entityId: s.id,
        level: step.approvalLevel,
        of: chain.length,
        dueAt: step.dueAt,
        title: `${c.applicationNo} — ${c.firstName} ${c.lastName}`,
        department: c.department?.name ?? '—',
        designation: c.designation?.name ?? '—',
        summary: `${s.schedule.interviewLevel.levelName}: calculated ${s.computedResult ?? '—'} (${Number(s.weightedScore).toFixed(1)}%), recommended ${s.recommendation ?? '—'}`,
        details: s.overrideRemarks,
        requestedBy: null,
        requestedAt: s.calculatedAt,
      });
    }
  }

  return NextResponse.json({ data: items });
}
