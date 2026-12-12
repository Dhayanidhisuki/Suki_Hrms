/**
 * GET /api/performance/cycles/[id]/setup — the cycle's industry preset, score
 *     blend and competency list.
 * PUT /api/performance/cycles/[id]/setup — save them (HR only).
 *     { industryPreset?, kpiWeightPct, competencyWeightPct, attendanceWeightPct?, feedbackWeightPct?, learningWeightPct?,
 *       attendanceRule?, learningRule?, feedbackMinResponses?, feedbackQuestions?: [{code,text}],
 *       competencies: [{code,name,description?,weightage}], applyChain?: boolean }
 *     The five weights add up to 100 (attendance / 360 / learning default 0 = off). learningRule
 *     also holds the overdue-mandatory-training check at finalisation (OFF | WARN | BLOCK).  — applyChain also sets the preset's approval chain
 *       and self-assessment days on the cycle.
 *
 * Changes only affect assessments started afterwards: start-assessment copies
 * the competencies and the blend onto each goal set.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { checkPerformanceHrPermission } from '@/lib/performance/access';
import { INDUSTRY_PRESETS, isIndustry } from '@/lib/performance/industryLibrary';
import { safeErrorMessage } from '@/lib/safeError';
import { DEFAULT_ATTENDANCE_RULE, parseAttendanceRule } from '@/lib/performance/attendanceConduct';
import { DEFAULT_FEEDBACK_QUESTIONS, parseFeedbackQuestions } from '@/lib/performance/feedback360';
import { DEFAULT_LEARNING_RULE, parseLearningRule } from '@/lib/performance/learningScore';

type Ctx = { params: Promise<{ id: string }> };

interface CompetencyLine { code?: unknown; name?: unknown; description?: unknown; weightage?: unknown }

export async function GET(request: NextRequest, { params }: Ctx) {
  try {
    const scope = getCompanyId(request);
    if ('error' in scope) return scope.error;
    const permErr = await checkPerformanceHrPermission(request);
    if (permErr) return permErr;
    const cycle = await prisma.performanceCycle.findFirst({
      where: { id: Number((await params).id), companyId: scope.companyId },
      select: {
        id: true, code: true, name: true, status: true, chainType: true, selfAssessmentDeadlineDays: true,
        industryPreset: true, kpiWeightPct: true, competencyWeightPct: true,
        attendanceWeightPct: true, feedbackWeightPct: true, attendanceRuleJson: true, feedbackMinResponses: true, feedbackQuestionsJson: true,
        learningWeightPct: true, learningRuleJson: true,
        competencies: { orderBy: { sortOrder: 'asc' } },
      },
    });
    if (!cycle) return NextResponse.json({ error: 'Cycle not found' }, { status: 404 });
    const { attendanceRuleJson, feedbackQuestionsJson, learningRuleJson, ...rest } = cycle;
    return NextResponse.json({
      ...rest,
      attendanceRule: parseAttendanceRule(attendanceRuleJson),
      learningRule: parseLearningRule(learningRuleJson),
      feedbackQuestions: parseFeedbackQuestions(feedbackQuestionsJson),
      defaults: { attendanceRule: DEFAULT_ATTENDANCE_RULE, feedbackQuestions: DEFAULT_FEEDBACK_QUESTIONS, learningRule: DEFAULT_LEARNING_RULE },
    });
  } catch (err) {
    console.error('[cycles/setup] GET failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to load cycle setup') }, { status: 500 });
  }
}

export async function PUT(request: NextRequest, { params }: Ctx) {
  try {
    const scope = getCompanyId(request);
    if ('error' in scope) return scope.error;
    const permErr = await checkPerformanceHrPermission(request);
    if (permErr) return permErr;
    const id = Number((await params).id);

    const cycle = await prisma.performanceCycle.findFirst({ where: { id, companyId: scope.companyId }, select: { id: true, status: true } });
    if (!cycle) return NextResponse.json({ error: 'Cycle not found' }, { status: 404 });
    if (cycle.status === 'CLOSED') return NextResponse.json({ error: 'This cycle is closed and read-only' }, { status: 409 });

    const body = (await request.json().catch(() => ({}))) as {
      industryPreset?: unknown; kpiWeightPct?: unknown; competencyWeightPct?: unknown; competencies?: unknown; applyChain?: unknown;
      attendanceWeightPct?: unknown; feedbackWeightPct?: unknown; attendanceRule?: unknown; feedbackMinResponses?: unknown; feedbackQuestions?: unknown;
      learningWeightPct?: unknown; learningRule?: unknown;
    };
    const industry = body.industryPreset == null || body.industryPreset === '' ? null : body.industryPreset;
    if (industry != null && !isIndustry(industry)) return NextResponse.json({ error: 'Unknown industry preset' }, { status: 400 });

    const kw = Number(body.kpiWeightPct);
    const cw = Number(body.competencyWeightPct);
    const aw = body.attendanceWeightPct == null || body.attendanceWeightPct === '' ? 0 : Number(body.attendanceWeightPct);
    const fw = body.feedbackWeightPct == null || body.feedbackWeightPct === '' ? 0 : Number(body.feedbackWeightPct);
    const lw = body.learningWeightPct == null || body.learningWeightPct === '' ? 0 : Number(body.learningWeightPct);
    if (![kw, cw, aw, fw, lw].every((w) => Number.isFinite(w) && w >= 0) || Math.abs(kw + cw + aw + fw + lw - 100) > 0.01) {
      return NextResponse.json({ error: 'KPI, competency, attendance & conduct, 360 and learning weights must add up to 100' }, { status: 400 });
    }
    const learningRule = body.learningRule && typeof body.learningRule === 'object' ? parseLearningRule(body.learningRule as object) : null;
    if (kw <= 0) return NextResponse.json({ error: 'The KPI weight must be above 0' }, { status: 400 });
    const minResponses = body.feedbackMinResponses == null ? 2 : Math.round(Number(body.feedbackMinResponses));
    if (!Number.isFinite(minResponses) || minResponses < 1 || minResponses > 10) {
      return NextResponse.json({ error: '360 minimum responses must be between 1 and 10' }, { status: 400 });
    }
    const rule = body.attendanceRule && typeof body.attendanceRule === 'object' ? parseAttendanceRule(body.attendanceRule as object) : null;
    const questions = Array.isArray(body.feedbackQuestions) ? parseFeedbackQuestions(JSON.stringify(body.feedbackQuestions)) : null;
    if (questions && new Set(questions.map((q) => q.code)).size !== questions.length) {
      return NextResponse.json({ error: '360 question codes must be unique' }, { status: 400 });
    }

    const raw = Array.isArray(body.competencies) ? (body.competencies as CompetencyLine[]) : [];
    const lines = raw.map((c, i) => ({
      code: String(c.code ?? '').trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 30),
      name: String(c.name ?? '').trim().slice(0, 150),
      description: c.description ? String(c.description).trim().slice(0, 500) : null,
      weightage: Number(c.weightage),
      sortOrder: i,
    }));
    for (const l of lines) {
      if (!l.code || !l.name) return NextResponse.json({ error: 'Every competency needs a code and a name' }, { status: 400 });
      if (!Number.isFinite(l.weightage) || l.weightage <= 0) return NextResponse.json({ error: `Weight for ${l.name} must be above 0` }, { status: 400 });
    }
    if (new Set(lines.map((l) => l.code)).size !== lines.length) return NextResponse.json({ error: 'Competency codes must be unique' }, { status: 400 });
    if (lines.length > 0 && Math.abs(lines.reduce((s, l) => s + l.weightage, 0) - 100) > 0.01) {
      return NextResponse.json({ error: 'Competency weights must add up to 100' }, { status: 400 });
    }
    if (lines.length === 0 && cw > 0) {
      return NextResponse.json({ error: 'Add competencies, or set the competency weight to 0' }, { status: 400 });
    }

    const preset = industry ? INDUSTRY_PRESETS[industry] : null;
    await prisma.$transaction([
      prisma.performanceCompetency.deleteMany({ where: { cycleId: id } }),
      ...(lines.length ? [prisma.performanceCompetency.createMany({ data: lines.map((l) => ({ cycleId: id, ...l })) })] : []),
      prisma.performanceCycle.update({
        where: { id },
        data: {
          industryPreset: industry,
          kpiWeightPct: kw,
          competencyWeightPct: cw,
          attendanceWeightPct: aw,
          feedbackWeightPct: fw,
          learningWeightPct: lw,
          feedbackMinResponses: minResponses,
          ...(rule ? { attendanceRuleJson: JSON.stringify(rule) } : {}),
          ...(learningRule ? { learningRuleJson: JSON.stringify(learningRule) } : {}),
          ...(questions ? { feedbackQuestionsJson: JSON.stringify(questions) } : {}),
          ...(body.applyChain === true && preset
            ? { chainType: preset.chainType, selfAssessmentDeadlineDays: preset.selfAssessmentDeadlineDays }
            : {}),
        },
      }),
    ]);
    const saved = await prisma.performanceCycle.findUnique({
      where: { id },
      select: {
        id: true, industryPreset: true, kpiWeightPct: true, competencyWeightPct: true, attendanceWeightPct: true, feedbackWeightPct: true,
        learningWeightPct: true, learningRuleJson: true,
        feedbackMinResponses: true, attendanceRuleJson: true, feedbackQuestionsJson: true,
        chainType: true, selfAssessmentDeadlineDays: true, competencies: { orderBy: { sortOrder: 'asc' } },
      },
    });
    if (!saved) return NextResponse.json({ error: 'Cycle not found' }, { status: 404 });
    const { attendanceRuleJson, feedbackQuestionsJson, learningRuleJson, ...rest } = saved;
    return NextResponse.json({ ...rest, attendanceRule: parseAttendanceRule(attendanceRuleJson), learningRule: parseLearningRule(learningRuleJson), feedbackQuestions: parseFeedbackQuestions(feedbackQuestionsJson) });
  } catch (err) {
    console.error('[cycles/setup] PUT failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to save cycle setup') }, { status: 500 });
  }
}
