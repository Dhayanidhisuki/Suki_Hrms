/**
 * Candidate API — list (with filters) + create (with duplicate check).
 * BRD §5.3, §5.2.
 *
 * GET  /api/recruitment/candidates?page=&limit=&search=&departmentId=&designationId=&statusId=&statusCodes=&jobPostingId=&sourceChannelId=
 *      `statusCodes` is a comma-separated list of RecruitmentStatus.statusCode; ignored when absent.
 *      With `flow=1` each row also carries its stage and next action (lib/recruitment/flow.ts), the
 *      response adds `stageCounts`, and `stage=` filters by that worked-out stage. The stage comes
 *      from each candidate's records, so this mode has to read every match before paging.
 * POST /api/recruitment/candidates  — create (auto applicationNo, duplicate check on mobile/email/aadhaar)
 */

import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { EVT, sendRecruitmentEmail } from '@/lib/recruitment/mailer';
import { candidateCreateSchema, firstIssue } from '@/lib/validations/recruitment';
import { allocateApplicationNo } from '@/lib/recruitment/candidate-sequence';
import { loadFlowsForActor } from '@/lib/recruitment/flow-facts';
import { aadhaarHash, maskSensitiveFields } from '@/lib/fieldEncryption';
import { getCompanyId } from '@/lib/companyScope';

const candidateInclude = {
  department: { select: { id: true, name: true, code: true } },
  designation: { select: { id: true, name: true, code: true } },
  jobPosting: { select: { id: true, title: true } },
  sourceChannel: { select: { id: true, channelName: true } },
  currentStatus: { select: { id: true, statusCode: true, statusName: true, color: true, stageCategory: true } },
  createdBy: { select: { id: true, email: true } },
} as const;

/**
 * Extra relations the pipeline grid needs to pick the right next step:
 * an interview still to be held, and where the latest proposal/offer stands.
 */
const pipelineInclude = {
  ...candidateInclude,
  interviewSchedules: {
    where: { status: { in: ['Pending', 'Scheduled'] } },
    select: { id: true },
    take: 1,
  },
  offerLetters: {
    orderBy: { createdAt: 'desc' },
    select: { status: true },
    take: 1,
  },
} satisfies Prisma.CandidateInclude;

export async function GET(request: NextRequest) {
  // Security audit 2026-11-07 (H6): company-scoped.
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;
  const { searchParams } = new URL(request.url);
  const page = parseInt(searchParams.get('page') ?? '1');
  const limit = parseInt(searchParams.get('limit') ?? '20');
  const search = searchParams.get('search') ?? '';
  const departmentId = searchParams.get('departmentId');
  const designationId = searchParams.get('designationId');
  const statusId = searchParams.get('statusId');
  const statusCodes = (searchParams.get('statusCodes') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const jobPostingId = searchParams.get('jobPostingId');
  const sourceChannelId = searchParams.get('sourceChannelId');

  // Security audit 2026-11-07 (H6): company-scoped. Legacy rows (companyId NULL) stay visible.
  const where: Record<string, unknown> = { deletedAt: null, AND: [{ OR: [{ companyId }, { companyId: null }] }] };
  if (search) {
    where.OR = [
      { applicationNo: { contains: search } },
      { firstName: { contains: search } },
      { lastName: { contains: search } },
      { mobile: { contains: search } },
      { email: { contains: search } },
    ];
  }
  if (departmentId) where.departmentId = parseInt(departmentId);
  if (designationId) where.designationId = parseInt(designationId);
  if (statusId) where.currentStatusId = parseInt(statusId);
  if (statusCodes.length) where.currentStatus = { statusCode: { in: statusCodes } };
  if (jobPostingId) where.jobPostingId = parseInt(jobPostingId);
  if (sourceChannelId) where.sourceChannelId = parseInt(sourceChannelId);
  const experienceType = searchParams.get('experienceType');
  if (experienceType) where.experienceType = experienceType;

  if (searchParams.get('flow') === '1') {
    const stage = searchParams.get('stage');
    const all = await prisma.candidate.findMany({ where, orderBy: { createdAt: 'desc' }, include: candidateInclude });
    const flows = await loadFlowsForActor(request, all);

    const stageCounts: Record<string, number> = {};
    for (const f of flows.values()) stageCounts[f.stage] = (stageCounts[f.stage] ?? 0) + 1;

    const matching = stage ? all.filter((c) => flows.get(c.id)?.stage === stage) : all;
    const rows = matching.slice((page - 1) * limit, page * limit);

    const nextFollowUps = await prisma.candidateFollowUp.findMany({
      where: { candidateId: { in: rows.map((r) => r.id) }, status: 'Open' },
      orderBy: { dueDate: 'asc' },
      select: { candidateId: true, dueDate: true, type: true },
    });
    const followUpOf = new Map<number, (typeof nextFollowUps)[number]>();
    for (const u of nextFollowUps) if (!followUpOf.has(u.candidateId)) followUpOf.set(u.candidateId, u);

    return NextResponse.json({
      data: rows.map((c) => ({
        ...c,
        fullName: `${c.firstName} ${c.lastName}`,
        flow: flows.get(c.id) ?? null,
        nextFollowUp: followUpOf.get(c.id) ?? null,
      })),
      pagination: { page, limit, total: matching.length, totalPages: Math.ceil(matching.length / limit) },
      stageCounts,
      total: all.length,
    });
  }

  const [data, total] = await Promise.all([
    prisma.candidate.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: pipelineInclude,
    }),
    prisma.candidate.count({ where }),
  ]);

  return NextResponse.json({
    data: data.map(({ interviewSchedules, offerLetters, ...c }) => ({
      ...maskSensitiveFields(c),
      fullName: `${c.firstName} ${c.lastName}`,
      hasPendingInterview: interviewSchedules.length > 0,
      latestOfferStatus: offerLetters[0]?.status ?? null,
    })),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
}

export async function POST(request: NextRequest) {
  // Security audit 2026-11-07 (H6): company-scoped.
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;
  const body = await request.json();
  const parsed = candidateCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: firstIssue(parsed.error), details: parsed.error.flatten() }, { status: 400 });
  }

  const { acknowledgeDuplicate, ...rest } = parsed.data;
  // A fresher has no previous job to record.
  const data = rest.experienceType === 'Fresher' ? { ...rest, experienceYears: null, previousCompany: null } : rest;

  // Duplicate check — soft warning on mobile, email, aadhaar (BRD §5.3)
  const duplicates = await prisma.candidate.findMany({
    where: {
      deletedAt: null,
      // Security audit 2026-11-07 (H6): company-scoped.
      AND: [{ OR: [{ companyId }, { companyId: null }] }],
      OR: [
        ...(data.mobile ? [{ mobile: data.mobile }] : []),
        ...(data.email ? [{ email: data.email }] : []),
        // Aadhaar is stored encrypted — match on its keyed hash, plus the plain
        // value for rows written before encryption (security audit 2026-11-07, M5).
        ...(data.aadhaar ? [{ aadhaarHash: aadhaarHash(data.aadhaar) }, { aadhaar: data.aadhaar }] : []),
      ],
    },
    select: { id: true, applicationNo: true, firstName: true, lastName: true, mobile: true, email: true },
  });

  if (duplicates.length > 0 && !acknowledgeDuplicate) {
    return NextResponse.json(
      {
        duplicateWarning: true,
        message: `Duplicate candidate(s) found: ${duplicates.map((d) => d.applicationNo).join(', ')} — continue anyway?`,
        duplicates,
      },
      { status: 409 }
    );
  }

  // Get the initial status (NEW)
  const newStatus = await prisma.recruitmentStatus.findUnique({ where: { statusCode: 'NEW' } });
  if (!newStatus) {
    return NextResponse.json({ error: 'RecruitmentStatus "NEW" not found — run seed script' }, { status: 500 });
  }

  const applicationNo = await allocateApplicationNo();
  const userId = Number(request.headers.get('x-user-id')) || null;

  const record = await prisma.candidate.create({
    data: {
      ...data,
      applicationNo,
      // Security audit 2026-11-07 (H6): company-scoped.
      companyId,
      currentStatusId: newStatus.id,
      dateOfBirth: data.dateOfBirth ?? null,
      aadhaar: data.aadhaar ?? null,
      createdById: userId,
    },
    include: candidateInclude,
  });

  // Log activity
  await prisma.candidateActivityLog.create({
    data: {
      candidateId: record.id,
      action: 'Candidate registered',
      toStatus: 'NEW',
      remarks: `Application ${applicationNo} created`,
      performedById: userId,
    },
  });

  // "Application Received" email — logged as Sent/Failed; never blocks registration.
  await sendRecruitmentEmail({ candidateId: record.id, event: EVT.APPLICATION_RECEIVED, triggeredBy: 'Auto' });

  return NextResponse.json(maskSensitiveFields({ ...record, fullName: `${record.firstName} ${record.lastName}` }), { status: 201 });
}
