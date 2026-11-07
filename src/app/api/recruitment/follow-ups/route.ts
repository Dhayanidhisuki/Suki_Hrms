/**
 * Candidate follow-ups — optional reminders HR keeps on a candidate. They never
 * block a stage.
 *
 * GET  /api/recruitment/follow-ups?bucket=overdue|today|upcoming|done&candidateId=&assignedToId=&search=&page=&limit=
 *      → { data, pagination, counts: { overdue, today, upcoming, done } }
 * POST /api/recruitment/follow-ups
 */

import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { firstIssue, followUpCreateSchema } from '@/lib/validations/recruitment';

export const followUpInclude = {
  candidate: { select: { id: true, applicationNo: true, firstName: true, lastName: true, mobile: true, email: true, currentStatus: { select: { statusName: true } } } },
  assignedTo: { select: { id: true, firstName: true, lastName: true } },
} as const;

/** Today in India at UTC midnight, the way a date-only column stores it. */
function todayIst(): Date {
  const ist = new Date(Date.now() + 330 * 60_000);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()));
}

export async function GET(request: NextRequest) {
  // Security audit 2026-11-07 (H6): company-scoped.
  const company = getCompanyId(request);
  if ('error' in company) return company.error;
  const { searchParams } = new URL(request.url);
  const page = Math.max(1, parseInt(searchParams.get('page') ?? '1') || 1);
  const limit = Math.min(200, Math.max(1, parseInt(searchParams.get('limit') ?? '20') || 20));
  const bucket = searchParams.get('bucket') ?? 'open';
  const candidateId = parseInt(searchParams.get('candidateId') ?? '') || null;
  const assignedToId = parseInt(searchParams.get('assignedToId') ?? '') || null;
  const search = searchParams.get('search')?.trim() ?? '';

  const today = todayIst();
  const tomorrow = new Date(today.getTime() + 86_400_000);

  const scope: Prisma.CandidateFollowUpWhereInput = {
    candidate: {
      deletedAt: null,
      AND: [{ OR: [{ companyId: company.companyId }, { companyId: null }] }],
      ...(search
        ? { OR: [{ applicationNo: { contains: search } }, { firstName: { contains: search } }, { lastName: { contains: search } }, { mobile: { contains: search } }] }
        : {}),
    },
    ...(candidateId ? { candidateId } : {}),
    ...(assignedToId ? { assignedToId } : {}),
  };

  const buckets: Record<string, Prisma.CandidateFollowUpWhereInput> = {
    overdue: { status: 'Open', dueDate: { lt: today } },
    today: { status: 'Open', dueDate: { gte: today, lt: tomorrow } },
    upcoming: { status: 'Open', dueDate: { gte: tomorrow } },
    done: { status: { in: ['Done', 'Cancelled'] } },
    open: { status: 'Open' },
  };
  const where: Prisma.CandidateFollowUpWhereInput = { AND: [scope, buckets[bucket] ?? buckets.open] };

  const [data, total, overdue, dueToday, upcoming, done] = await Promise.all([
    prisma.candidateFollowUp.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: bucket === 'done' ? [{ updatedAt: 'desc' }] : [{ dueDate: 'asc' }, { id: 'asc' }],
      include: followUpInclude,
    }),
    prisma.candidateFollowUp.count({ where }),
    prisma.candidateFollowUp.count({ where: { AND: [scope, buckets.overdue] } }),
    prisma.candidateFollowUp.count({ where: { AND: [scope, buckets.today] } }),
    prisma.candidateFollowUp.count({ where: { AND: [scope, buckets.upcoming] } }),
    prisma.candidateFollowUp.count({ where: { AND: [scope, buckets.done] } }),
  ]);

  return NextResponse.json({
    data,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    counts: { overdue, today: dueToday, upcoming, done },
  });
}

export async function POST(request: NextRequest) {
  const company = getCompanyId(request);
  if ('error' in company) return company.error;
  const parsed = followUpCreateSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: firstIssue(parsed.error), details: parsed.error.flatten() }, { status: 400 });
  }
  const candidate = await prisma.candidate.findFirst({ where: { id: parsed.data.candidateId, deletedAt: null, OR: [{ companyId: company.companyId }, { companyId: null }] }, select: { id: true } });
  if (!candidate) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });

  const userId = Number(request.headers.get('x-user-id')) || null;
  const record = await prisma.candidateFollowUp.create({
    data: {
      candidateId: parsed.data.candidateId,
      dueDate: parsed.data.dueDate,
      dueTime: parsed.data.dueTime || null,
      type: parsed.data.type,
      notes: parsed.data.notes || null,
      assignedToId: parsed.data.assignedToId ?? null,
      createdById: userId,
    },
    include: followUpInclude,
  });
  await prisma.candidateActivityLog.create({
    data: {
      candidateId: record.candidateId,
      action: `Follow-up added — ${record.type}`,
      remarks: record.notes,
      performedById: userId,
    },
  });
  return NextResponse.json(record, { status: 201 });
}
