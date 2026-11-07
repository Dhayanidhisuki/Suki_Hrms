/**
 * Interview Schedule API — list (filter by candidate/interviewer/status) + create.
 * BRD §4.6–4.9. On create the level-gating, panel and interview-type rules run
 * (lib/recruitment/interview-rules.ts) and the criteria + weightage + level
 * config is snapshotted so later master edits never change a past evaluation
 * (BRD §12).
 *
 * GET  /api/recruitment/interview-schedules?candidateId=&interviewerId=&mine=1&status=&page=&limit=
 * POST /api/recruitment/interview-schedules
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { interviewScheduleCreateSchema } from '@/lib/validations/recruitment';
import { assertCanSchedule, getActor, resolveInterviewPlace, RuleError } from '@/lib/recruitment/interview-rules';
import { EVT } from '@/lib/recruitment/mailer';
import { sendInterviewEmails } from '@/lib/recruitment/interview-mail';
import { getCompanyId } from '@/lib/companyScope';

const include = {
  candidate: { select: { id: true, applicationNo: true, firstName: true, lastName: true, mobile: true, email: true } },
  interviewLevel: { select: { id: true, levelName: true, levelCode: true } },
  interviewType: { select: { id: true, typeName: true, typeCode: true } },
  interviewer: { select: { id: true, firstName: true, lastName: true } },
  unit: { select: { id: true, name: true } },
  evaluations: { include: { criteria: { select: { id: true, criteriaName: true } } } },
  evaluationSummary: true,
} as const;

export async function GET(request: NextRequest) {
  // Security audit 2026-11-07 (H6): company-scoped.
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;
  const { searchParams } = new URL(request.url);
  const page = parseInt(searchParams.get('page') ?? '1');
  const limit = parseInt(searchParams.get('limit') ?? '20');
  const candidateId = searchParams.get('candidateId');
  const interviewerId = searchParams.get('interviewerId');
  const status = searchParams.get('status');

  // A login without HR permission (an assigned interviewer) only ever sees
  // its own interviews, whatever filters it sends — see INTERVIEWER_* in proxy.ts.
  const interviewerOnly = request.headers.get('x-interviewer-only') === '1';

  // Security audit 2026-11-07 (H6): company-scoped (applies to the interviewer-only branch too).
  const where: Record<string, unknown> = { candidate: { deletedAt: null, OR: [{ companyId }, { companyId: null }] } };
  if (candidateId) where.candidateId = parseInt(candidateId);
  if (interviewerOnly || searchParams.get('mine') === '1') {
    // "My Interviews" — only the signed-in employee's own assignments.
    const actor = await getActor(request);
    if (!actor.employeeId) {
      return NextResponse.json({ data: [], pagination: { page, limit, total: 0, totalPages: 0 }, notLinked: true });
    }
    where.interviewerId = actor.employeeId;
  } else if (interviewerId) {
    where.interviewerId = parseInt(interviewerId);
  }
  if (status) where.status = status;

  const [data, total] = await Promise.all([
    prisma.interviewSchedule.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { scheduledDate: 'desc' },
      include,
    }),
    prisma.interviewSchedule.count({ where }),
  ]);

  return NextResponse.json({ data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
}

export async function POST(request: NextRequest) {
  // Security audit 2026-11-07 (H6): company-scoped.
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;
  const body = await request.json();
  const parsed = interviewScheduleCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const candidate = await prisma.candidate.findFirst({
    where: { id: parsed.data.candidateId, deletedAt: null, OR: [{ companyId }, { companyId: null }] },
    include: { currentStatus: { select: { statusCode: true } } },
  });
  if (!candidate) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });

  // Level gating, panel eligibility and interview-type rules.
  let proc;
  try {
    proc = await assertCanSchedule(
      { ...candidate, currentStatusCode: candidate.currentStatus?.statusCode ?? null },
      parsed.data,
    );
  } catch (e) {
    if (e instanceof RuleError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const [levelRow, typeRow] = await Promise.all([
    prisma.interviewLevel.findUnique({ where: { id: parsed.data.interviewLevelId } }),
    prisma.interviewType.findUnique({ where: { id: parsed.data.interviewTypeId } }),
  ]);

  // Snapshot the criteria config for this level+type (BRD §12)
  const criteriaConfigs = await prisma.interviewScoreConfig.findMany({
    where: {
      interviewLevelId: parsed.data.interviewLevelId,
      interviewTypeId: parsed.data.interviewTypeId,
      isActive: true,
      // Match by department/designation if candidate has them, else global
      OR: [
        { departmentId: candidate.departmentId ?? -1, designationId: candidate.designationId ?? -1 },
        { departmentId: null, designationId: null },
      ],
    },
    include: { criteria: true },
  });

  const processSnapshot = JSON.stringify({
    capturedAt: new Date().toISOString(),
    process: proc ? { id: proc.id, processName: proc.processName, effectiveFrom: proc.effectiveFrom.toISOString() } : null,
    level: levelRow && {
      id: levelRow.id,
      levelCode: levelRow.levelCode,
      levelName: levelRow.levelName,
      sequenceNo: levelRow.sequenceNo,
      mandatory: levelRow.mandatory,
      minPassingScore: levelRow.minPassingScore == null ? null : Number(levelRow.minPassingScore),
      maxAttempts: levelRow.maxAttempts,
      autoProgressNext: levelRow.autoProgressNext,
      allowReinterview: levelRow.allowReinterview,
    },
    type: typeRow && {
      id: typeRow.id,
      typeName: typeRow.typeName,
      mode: typeRow.mode,
      scoreRequired: typeRow.scoreRequired,
      remarksRequired: typeRow.remarksRequired,
      evaluationRequired: typeRow.evaluationRequired,
    },
    criteria: criteriaConfigs.map((c) => ({
      criteriaId: c.criteriaId,
      criteriaName: c.criteria?.criteriaName,
      mandatory: c.criteria?.mandatory ?? true,
      remarksRequired: c.criteria?.remarksRequired ?? false,
      maxScore: Number(c.maxScore),
      minScore: Number(c.minScore),
      weightage: Number(c.weightage),
      passingScore: Number(c.passingScore),
      ratingScale: c.ratingScale,
    })),
  });

  // Only what the chosen Mode uses is kept. `locationOrLink` stays the one line the
  // emails and the portal print: the link when online, "Unit — spot" when in person.
  const place = await resolveInterviewPlace(parsed.data, request);
  if ('error' in place) return NextResponse.json({ error: place.error }, { status: 400 });

  const record = await prisma.interviewSchedule.create({
    data: {
      ...parsed.data,
      ...place,
      endTime: parsed.data.endTime ?? null,
      status: 'Scheduled',
      processSnapshot,
    },
    include,
  });

  // Update candidate status to INTERVIEW_SCHEDULED
  const interviewStatus = await prisma.recruitmentStatus.findUnique({ where: { statusCode: 'INTERVIEW_SCHEDULED' } });
  if (interviewStatus && candidate.currentStatusId !== interviewStatus.id) {
    const fromStatus = candidate.currentStatus?.statusCode ?? null;
    await prisma.$transaction([
      prisma.candidate.update({ where: { id: candidate.id }, data: { currentStatusId: interviewStatus.id } }),
      prisma.candidateActivityLog.create({
        data: {
          candidateId: candidate.id,
          action: `Interview scheduled — ${record.interviewLevel?.levelName ?? ''}`,
          fromStatus,
          toStatus: 'INTERVIEW_SCHEDULED',
          remarks: `${new Date(parsed.data.scheduledDate).toLocaleDateString()} ${parsed.data.startTime}`,
        },
      }),
    ]);
  }

  // Invitation to the candidate and assignment notice to the interviewer.
  await sendInterviewEmails(record.id, EVT.INTERVIEW_SCHEDULED, 'Auto', Number(request.headers.get('x-user-id')) || null);

  return NextResponse.json(record, { status: 201 });
}
