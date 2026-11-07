/**
 * The recruitment approval steps waiting on one user — shared by the approvals
 * queue pages and the sidebar badge, so the badge never counts something the
 * queue would not show (your own requests, steps for someone else).
 *
 * Only the ACTIVE step of each chain (lowest level still Pending) that this
 * user may decide is returned.
 *
 * Selection proposals raised before the approval engine existed have no steps
 * at all and could never be decided; they are given their chain the first time
 * the queue is read.
 */

import { prisma } from '@/lib/prisma';
import type { Actor } from './interview-rules';
import { activeStep, canDecide, latestChain, startChain, type EntityType } from './approval-chain';

export interface PendingItem {
  id: number;
  approvalId: number;
  entityType: EntityType;
  entityId: number;
  level: number;
  of: number;
  dueAt: Date | null;
  title: string;
  department: string;
  designation: string;
  summary: string;
  details: string | null;
  requestedBy: string | null;
  requestedAt: Date | null;
}

/** Draft selection proposals with no approval steps get a chain now (one-off, per proposal). */
async function backfillSelectionChains(): Promise<void> {
  const drafts = await prisma.offerLetter.findMany({
    where: { status: 'Draft' },
    select: { id: true, employmentType: true, proposedSalary: true, candidate: { select: { departmentId: true, designationId: true } } },
  });
  for (const o of drafts) {
    const has = await prisma.recruitmentApproval.count({ where: { entityType: 'Selection', entityId: o.id } });
    if (has > 0) continue;
    await prisma.$transaction((tx) =>
      startChain(tx, 'Selection', o.id, {
        departmentId: o.candidate?.departmentId ?? null,
        designationId: o.candidate?.designationId ?? null,
        employmentType: o.employmentType,
        amount: o.proposedSalary != null ? Number(o.proposedSalary) : null,
      }),
    );
  }
}

export async function listPendingApprovals(actor: Actor, type?: EntityType | string | null, companyId?: number): Promise<PendingItem[]> {
  // Security audit 2026-11-07 (H6): company-scoped when the caller passes its companyId.
  // Legacy rows (companyId NULL) stay visible. Omitted → unchanged (global) behaviour.
  const own = companyId != null ? { OR: [{ companyId }, { companyId: null }] } : {};
  const ownCandidate = companyId != null ? { candidate: own } : {};
  if (!type || type === 'Selection') {
    try { await backfillSelectionChains(); } catch { /* never block the queue */ }
  }

  const pending = await prisma.recruitmentApproval.findMany({
    where: { status: 'Pending', ...(type ? { entityType: type } : {}) },
    orderBy: { createdAt: 'asc' },
  });

  const seen = new Set<string>();
  const items: PendingItem[] = [];
  for (const p of pending) {
    const key = `${p.entityType}:${p.entityId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const chain = await latestChain(p.entityType as EntityType, p.entityId);
    const step = activeStep(chain);
    if (!step) continue;

    if (p.entityType === 'Requisition') {
      const r = await prisma.manpowerRequisition.findFirst({
        where: { id: p.entityId, deletedAt: null, status: 'Pending Approval', ...own },
        include: { department: { select: { name: true } }, designation: { select: { name: true } }, raisedBy: { select: { email: true } } },
      });
      if (!r || !canDecide(step, actor, r.raisedByUserId)) continue;
      items.push({
        id: step.id, approvalId: step.id, entityType: 'Requisition', entityId: r.id,
        level: step.approvalLevel, of: chain.length, dueAt: step.dueAt,
        title: `${r.requisitionNo} — ${r.title}`,
        department: r.department.name, designation: r.designation.name,
        summary: `${r.vacancies} vacanc${r.vacancies === 1 ? 'y' : 'ies'} · ${r.recruitmentType}${r.maxSalary ? ` · up to ₹${Number(r.maxSalary).toLocaleString('en-IN')}` : ''}`,
        details: r.justification, requestedBy: r.raisedBy?.email ?? null, requestedAt: r.submittedAt,
      });
    } else if (p.entityType === 'Selection') {
      const o = await prisma.offerLetter.findFirst({
        where: { id: p.entityId, status: 'Draft', ...ownCandidate },
        include: {
          candidate: { select: { id: true, applicationNo: true, firstName: true, lastName: true, department: { select: { name: true } }, designation: { select: { name: true } } } },
          createdBy: { select: { email: true } },
        },
      });
      if (!o || !canDecide(step, actor, o.createdById)) continue;
      const scores = await prisma.interviewEvaluationSummary.findMany({ where: { result: 'Pass', schedule: { candidateId: o.candidateId } }, select: { weightedScore: true } });
      const avg = scores.length ? scores.reduce((s, x) => s + Number(x.weightedScore), 0) / scores.length : null;
      items.push({
        id: step.id, approvalId: step.id, entityType: 'Selection', entityId: o.id,
        level: step.approvalLevel, of: chain.length, dueAt: step.dueAt,
        title: `${o.offerNo} — ${o.candidate.firstName} ${o.candidate.lastName}`,
        department: o.candidate.department?.name ?? '—', designation: o.candidate.designation?.name ?? '—',
        summary: `CTC ₹${Number(o.proposedSalary ?? 0).toLocaleString('en-IN')} · ${o.employmentType ?? '—'} · joining ${o.joiningDate ? new Date(o.joiningDate).toLocaleDateString('en-IN') : '—'}${avg != null ? ` · interview score ${avg.toFixed(1)}%` : ''}`,
        details: o.remarks, requestedBy: o.createdBy?.email ?? null, requestedAt: o.createdAt,
      });
    } else if (p.entityType === 'InterviewOverride') {
      const s = await prisma.interviewEvaluationSummary.findFirst({
        where: { id: p.entityId, overrideStatus: 'Pending', ...(companyId != null ? { schedule: ownCandidate } : {}) },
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
        id: step.id, approvalId: step.id, entityType: 'InterviewOverride', entityId: s.id,
        level: step.approvalLevel, of: chain.length, dueAt: step.dueAt,
        title: `${c.applicationNo} — ${c.firstName} ${c.lastName}`,
        department: c.department?.name ?? '—', designation: c.designation?.name ?? '—',
        summary: `${s.schedule.interviewLevel.levelName}: calculated ${s.computedResult ?? '—'} (${Number(s.weightedScore).toFixed(1)}%), recommended ${s.recommendation ?? '—'}`,
        details: s.overrideRemarks, requestedBy: null, requestedAt: s.calculatedAt,
      });
    }
  }
  return items;
}
