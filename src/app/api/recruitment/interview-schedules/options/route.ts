/**
 * Scheduling options for one candidate — GET /api/recruitment/interview-schedules/options?candidateId=
 *
 * Tells the scheduler which levels the candidate can be put through right now
 * (BRD §4.8: the next level opens only after the previous mandatory one is
 * passed), the interview type each level uses, and the eligible interviewers
 * from the Interview Panel master (§4.9).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { defaultModeForType, eligibleInterviewerIds, levelProgress, resolveProcess } from '@/lib/recruitment/interview-rules';
import { empId } from '@/lib/employeeId';
import { getCompanyId } from '@/lib/companyScope';

type State = 'available' | 'passed' | 'open' | 'blocked' | 'failed' | 'exhausted';

export async function GET(request: NextRequest) {
  // Security audit 2026-11-07 (H6): company-scoped.
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;
  const candidateId = Number(new URL(request.url).searchParams.get('candidateId'));
  if (!candidateId) return NextResponse.json({ error: 'candidateId is required' }, { status: 400 });

  const candidate = await prisma.candidate.findFirst({ where: { id: candidateId, deletedAt: null, OR: [{ companyId }, { companyId: null }] } });
  if (!candidate) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });

  const proc = await resolveProcess(candidate);
  const progress = await levelProgress(candidateId);

  // Without a configured process every active level is offered (as before).
  const source = proc
    ? proc.levels
    : (await prisma.interviewLevel.findMany({ where: { isActive: true, deletedAt: null }, orderBy: { sequenceNo: 'asc' } })).map((l) => ({
        interviewLevelId: l.id,
        interviewTypeId: l.interviewTypeId,
        sequence: l.sequenceNo,
        mandatory: l.mandatory,
        passScore: null,
        levelCode: l.levelCode,
        levelName: l.levelName,
        isActive: true,
      }));

  const types = await prisma.interviewType.findMany({ where: { id: { in: [...new Set(source.map((s) => s.interviewTypeId))] } } });
  const levels = await prisma.interviewLevel.findMany({ where: { id: { in: source.map((s) => s.interviewLevelId) } } });
  const typeById = new Map(types.map((t) => [t.id, t]));
  const levelById = new Map(levels.map((l) => [l.id, l]));

  // No process: the master may hold two levels for one step (same sequence, e.g. L2 and
  // LEVEL_2). A step counts as done / in progress when any of its levels is.
  const siblingOf = (l: (typeof source)[number], pick: 'passed' | 'hasOpen') =>
    !proc && source.some((o) => o.interviewLevelId !== l.interviewLevelId && o.sequence === l.sequence && progress.get(o.interviewLevelId)?.[pick]);

  const out = [];
  let blockedBy: string | null = null;
  for (const l of source) {
    const prog = progress.get(l.interviewLevelId);
    const stepPassed = Boolean(prog?.passed) || siblingOf(l, 'passed');
    const lv = levelById.get(l.interviewLevelId);
    const type = typeById.get(l.interviewTypeId);
    let state: State = 'available';
    let reason: string | null = null;

    if (!l.isActive) { state = 'blocked'; reason = 'Level is inactive'; }
    else if (stepPassed) state = 'passed';
    else if (prog?.hasOpen || siblingOf(l, 'hasOpen')) { state = 'open'; reason = 'Interview already scheduled'; }
    else if (prog?.lastResult === 'Fail') { state = 'failed'; reason = 'Candidate failed this level'; }
    else if (prog?.lastResult === 'Re-interview' && !lv?.allowReinterview) { state = 'blocked'; reason = 'Re-interview not allowed'; }
    else if (lv?.maxAttempts && (prog?.attempts ?? 0) >= lv.maxAttempts) { state = 'exhausted'; reason = `Maximum ${lv.maxAttempts} attempt(s) reached`; }
    else if (blockedBy) { state = 'blocked'; reason = `Pass ${blockedBy} first`; }

    if (l.mandatory && !stepPassed && !blockedBy) blockedBy = l.levelName;

    const panel = await eligibleInterviewerIds(candidate, l.interviewLevelId);
    const emps = panel.restricted
      ? await prisma.employee.findMany({
          where: { id: { in: panel.ids } },
          select: { id: true, firstName: true, lastName: true, employeeCode: true, oldEmployeeCode: true },
          orderBy: { firstName: 'asc' },
        })
      : [];

    out.push({
      interviewLevelId: l.interviewLevelId,
      levelCode: l.levelCode,
      levelName: l.levelName,
      sequence: l.sequence,
      mandatory: l.mandatory,
      interviewTypeId: l.interviewTypeId,
      typeName: type?.typeName ?? null,
      /** The Mode to pre-select; the user may change it, and what is required follows their pick. */
      defaultMode: defaultModeForType(type?.mode),
      state,
      reason,
      interviewers: {
        restricted: panel.restricted,
        items: emps.map((e) => ({ id: e.id, label: `${empId(e)} — ${e.firstName} ${e.lastName}` })),
      },
    });
  }

  return NextResponse.json({
    process: proc ? { id: proc.id, processName: proc.processName } : null,
    levels: out,
    candidate: { mobile: candidate.mobile },
  });
}
