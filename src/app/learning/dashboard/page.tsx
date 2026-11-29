'use client';

import { useState, useEffect, useMemo } from 'react';
import { Alert, MiniBarChart, DonutChart, PageHeader, SectionCard, Spinner, Tabs } from '@/components/ui';
import type { ActivitySeries, DesignationLevels } from '@/lib/learning/dashboardExtras';
import SummaryCards from '@/components/learning/dashboard/SummaryCards';
import DesignationSkillLevels from '@/components/learning/dashboard/DesignationSkillLevels';
import LearningActivity from '@/components/learning/dashboard/LearningActivity';
import CourseProgress, { type CourseProgressRow } from '@/components/learning/dashboard/CourseProgress';
import UpcomingSessions, { type UpcomingSession } from '@/components/learning/dashboard/UpcomingSessions';
import SkillGapHeatmap from '@/components/learning/dashboard/SkillGapHeatmap';
import TopSkillGaps from '@/components/learning/dashboard/TopSkillGaps';
import ExpiringSoon from '@/components/learning/dashboard/ExpiringSoon';
import WaitingForYou from '@/components/learning/dashboard/WaitingForYou';
import { SkeletonBlock } from '@/components/learning/dashboard/parts';
import { expiringLevels, gapHeatmap, topSkillGaps, type EmployeeLevelRow, type MatrixRow, type SkillInfo } from '@/components/learning/dashboard/derive';

interface Kpis {
  tnaPending: number;
  nominationsPending: number;
  schedulesUpcoming: number;
  schedulesCompletedThisMonth: number;
  plansApproved: number;
  plansDraft: number;
  competencyGaps: number;
  feedbackPending: number;
  programs: number;
  trainers: number;
  venues: number;
  trainingHoursThisMonth: number;
  estimatedCostYtd: number;
  budgetUtilizationPct: number;
  mandatoryPending: number;
  /** Mandatory nominations already past approval (NOMINATED/APPROVED). */
  mandatoryPendingPostApproval?: number;
  avgAssessmentScore: number;
  avgEffectivenessImprovement: number;
  certificatesIssued: number;
  completionPct: number;
  coveragePct: number;
  attendancePct: number;
  assessmentPassPct: number;
  competencyGapPct: number;
  skillGapPct: number;
  gapClosurePct: number;
  hoursPerEmployee: number;
}

/** Online courses + skill flow (lib/learning/dashboardExtras.ts). */
interface Online {
  coursesPublished: number; enrolActive: number; enrolInProgress: number; enrolOverdue: number; coursesCompletedThisMonth: number;
  pathsActive: number; pathLearners: number; onlineHoursThisMonth: number;
  testReviewsPending: number; signOffsPending: number;
  autoAssignedThisMonth: number; appraisalNeedsOpen: number; appraisalSkillNeeds: number;
  skillPairs: number; skillsMetPct: number; skillGapsOpen: number; skillsSinglePerson: number; skillLevelsExpired: number; skillLevelsExpiringSoon: number;
  // Overview (Idea A).
  activeLearners: number; completionsByWeek: number[];
  classroomNominees: number; classroomAttended: number; classroomAbsent: number;
  avgTestScore: number | null; testsSubmittedThisMonth: number;
  designationLevels: DesignationLevels[]; activity: ActivitySeries; courseProgress: CourseProgressRow[];
}

interface Charts {
  monthly: { month: string; scheduled: number; completed: number; hours: number; cost: number }[];
  nominationsByStatus: { name: string; value: number }[];
  effectivenessByRating: { name: string; value: number }[];
  attendanceByStatus: { name: string; value: number }[];
  assessmentResults: { name: string; value: number }[];
  byDepartment: { name: string; value: number }[];
  byCategory: { name: string; value: number }[];
  mandatoryVsOptional: { name: string; value: number }[];
  costByMonth: { month: string; cost: number }[];
  preVsPost: { name: string; value: number }[];
  skillDistribution: { name: string; value: number }[];
  effectivenessTrend: { name: string; value: number }[];
}

type ScheduleRow = UpcomingSession;

type DashTab = 'overview' | 'metrics' | 'analytics';

/** Compact stat tile — keeps every KPI visible without the heavy card look. */
type Tone = 'good' | 'warn' | 'bad' | 'info';
const TONE: Record<Tone, string> = { good: 'var(--color-success)', warn: 'var(--color-warning)', bad: 'var(--color-danger)', info: 'var(--color-info)' };
/** Waiting items: amber when any, red when many, green when none. */
const queue = (n: number | undefined, many = 10): Tone => (!n ? 'good' : n >= many ? 'bad' : 'warn');
/** A percentage where higher is better. */
const higher = (n: number | undefined, good = 80, ok = 50): Tone => ((n ?? 0) >= good ? 'good' : (n ?? 0) >= ok ? 'warn' : 'bad');
/** A percentage where lower is better (gaps). */
const lower = (n: number | undefined, good = 10, ok = 30): Tone => ((n ?? 0) <= good ? 'good' : (n ?? 0) <= ok ? 'warn' : 'bad');

function StatTile({ label, value, hint, tone }: { label: string; value: string | number; hint?: string; tone?: Tone }) {
  const c = tone ? TONE[tone] : null;
  return (
    <div
      className="rounded-lg border px-3 py-2.5"
      style={{
        borderColor: c ? `color-mix(in srgb, ${c} 35%, var(--border-main))` : 'var(--border-main)',
        borderLeftWidth: c ? 3 : 1,
        borderLeftColor: c ?? 'var(--border-main)',
        backgroundColor: c ? `color-mix(in srgb, ${c} 7%, var(--bg-card))` : 'var(--bg-card)',
      }}
    >
      <div className="text-[11px] font-medium uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>{label}</div>
      <div className="mt-0.5 text-lg font-semibold tabular-nums" style={{ color: c ?? 'var(--text-primary)' }}>{value}</div>
      {hint && <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{hint}</div>}
    </div>
  );
}

/** Read an existing GET endpoint for the overview blocks; null when it is unavailable. */
async function getJson(url: string): Promise<unknown> {
  try {
    const res = await fetch(url);
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/** /api/trainers and /api/training-venues return [{ id, name }]. */
const nameMap = (j: unknown) => new Map(Array.isArray(j) ? (j as { id: number; name: string }[]).map((x) => [x.id, x.name] as const) : []);
/** List endpoints that answer { data: [...] }. */
const dataOf = <T,>(j: unknown): T[] | null => (j && typeof j === 'object' && Array.isArray((j as { data?: unknown }).data) ? (j as { data: T[] }).data : null);

export default function TrainingDashboardPage() {
  const [kpis, setKpis] = useState<Kpis | null>(null);
  const [online, setOnline] = useState<Online | null>(null);
  const [charts, setCharts] = useState<Charts | null>(null);
  const [upcoming, setUpcoming] = useState<ScheduleRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<DashTab>('overview');
  // Overview blocks read from existing GET endpoints (skill matrix, levels, trainer / venue names).
  const [matrix, setMatrix] = useState<MatrixRow[] | null>(null);
  const [levels, setLevels] = useState<EmployeeLevelRow[] | null>(null);
  const [skillInfo, setSkillInfo] = useState<SkillInfo[] | null>(null);
  const [trainers, setTrainers] = useState<Map<number, string>>(() => new Map());
  const [venues, setVenues] = useState<Map<number, string>>(() => new Map());
  const [extrasLoading, setExtrasLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    fetch('/api/training-dashboard')
      .then(async (res) => {
        if (!res.ok) throw new Error((await res.json()).error ?? 'Failed to fetch');
        return res.json();
      })
      .then((json) => {
        if (!mounted) return;
        setKpis(json.data.kpis);
        setOnline(json.data.online ?? null);
        setCharts(json.data.charts);
        setUpcoming(json.data.upcomingList);
      })
      .catch((err) => { if (mounted) setError(err instanceof Error ? err.message : 'Unknown error'); })
      .finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    let mounted = true;
    Promise.all([
      getJson('/api/skill-matrix?view=employee'),
      getJson('/api/employee-skill-levels'),
      getJson('/api/skills'),
      getJson('/api/trainers'),
      getJson('/api/training-venues'),
    ])
      .then(([m, l, s, t, v]) => {
        if (!mounted) return;
        setMatrix(dataOf<MatrixRow>(m));
        setLevels(dataOf<EmployeeLevelRow>(l));
        setSkillInfo(dataOf<SkillInfo>(s));
        setTrainers(nameMap(t));
        setVenues(nameMap(v));
      })
      .finally(() => { if (mounted) setExtrasLoading(false); });
    return () => { mounted = false; };
  }, []);

  // Mandatory PENDING nominations are already inside nominationsPending, so
  // only the mandatory ones past approval are added here — no double count.
  const mandatoryApprovedPending = kpis?.mandatoryPendingPostApproval ?? 0;

  const heatmap = useMemo(() => (matrix ? gapHeatmap(matrix) : null), [matrix]);
  const topGaps = useMemo(() => (matrix ? topSkillGaps(matrix) : []), [matrix]);
  const expiring = useMemo(
    () => (matrix && levels && skillInfo ? expiringLevels(levels, skillInfo, matrix, new Date()) : []),
    [matrix, levels, skillInfo],
  );
  const gapSpread = useMemo(() => {
    if (!heatmap) return null;
    const withGaps = heatmap.departments.filter((d) => d.total > 0);
    return { departments: withGaps.length, top: withGaps[0] ?? null };
  }, [heatmap]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Learning"
        title="Training Dashboard"
        description="Training health at a glance — switch tabs for full metrics and analytics."
        actions={(
          <Tabs<DashTab>
            variant="segmented"
            active={tab}
            onChange={setTab}
            tabs={[
              { key: 'overview', label: 'Overview' },
              { key: 'metrics', label: 'All Metrics' },
              { key: 'analytics', label: 'Analytics' },
            ]}
          />
        )}
      />

      {error && <Alert tone="danger">{error}</Alert>}

      {/* Six KPI tiles — skills met, open gaps, hours this month, courses completed, reviews, expiring levels */}
      <SummaryCards data={online} loading={loading} gapSpread={gapSpread} />

      {/* ── Overview: gap heatmap + hours, top gaps + expiring, sessions + waiting list, designation levels + course progress ── */}
      {tab === 'overview' && (
        loading && !online ? (
          <div className="grid gap-4 xl:grid-cols-12">
            <SkeletonBlock className="h-72 xl:col-span-7" />
            <SkeletonBlock className="h-72 xl:col-span-5" />
            <SkeletonBlock className="h-64 xl:col-span-6" />
            <SkeletonBlock className="h-64 xl:col-span-6" />
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-4 xl:grid-cols-12">
              <div className="min-w-0 xl:col-span-7"><SkillGapHeatmap map={heatmap} loading={extrasLoading} /></div>
              <div className="min-w-0 xl:col-span-5"><LearningActivity activity={online?.activity ?? null} /></div>
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <TopSkillGaps rows={topGaps} loading={extrasLoading} available={!!matrix} />
              <ExpiringSoon rows={expiring} loading={extrasLoading} available={!!(matrix && levels && skillInfo)} />
            </div>
            <div className="grid gap-4 xl:grid-cols-12">
              <div className="min-w-0 xl:col-span-7">
                <UpcomingSessions
                  rows={upcoming}
                  trainers={trainers}
                  venues={venues}
                  month={online ? { nominees: online.classroomNominees, attended: online.classroomAttended, absent: online.classroomAbsent } : null}
                />
              </div>
              <div className="min-w-0 xl:col-span-5">
                <WaitingForYou
                  counts={kpis || online ? {
                    testReviews: online?.testReviewsPending ?? 0,
                    signOffs: online?.signOffsPending ?? 0,
                    nominations: kpis?.nominationsPending ?? 0,
                    overdueCourses: online?.enrolOverdue ?? 0,
                    trainingNeeds: kpis?.tnaPending ?? 0,
                    feedback: kpis?.feedbackPending ?? 0,
                    mandatory: mandatoryApprovedPending,
                  } : null}
                />
              </div>
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <DesignationSkillLevels rows={online?.designationLevels ?? []} />
              <CourseProgress rows={online?.courseProgress ?? []} />
            </div>
          </div>
        )
      )}

      {/* ── All Metrics: every KPI preserved, grouped as quiet stat tiles ── */}
      {tab === 'metrics' && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <SectionCard title="Pipeline">
            <div className="grid grid-cols-2 gap-2">
              <StatTile tone={queue(kpis?.tnaPending)} label="Pending TNA" value={kpis?.tnaPending ?? 0} />
              <StatTile tone={queue(kpis?.nominationsPending)} label="Pending Nominations" value={kpis?.nominationsPending ?? 0} />
              <StatTile label="Upcoming Schedules" value={kpis?.schedulesUpcoming ?? 0} />
              <StatTile label="Completed This Month" value={kpis?.schedulesCompletedThisMonth ?? 0} />
              <StatTile label="Approved Plans" value={kpis?.plansApproved ?? 0} />
              <StatTile label="Draft Plans" value={kpis?.plansDraft ?? 0} />
            </div>
          </SectionCard>
          <SectionCard title="Delivery">
            <div className="grid grid-cols-2 gap-2">
              <StatTile label="Programs" value={kpis?.programs ?? 0} />
              <StatTile label="Trainers" value={kpis?.trainers ?? 0} />
              <StatTile label="Venues" value={kpis?.venues ?? 0} />
              <StatTile label="Certificates Issued" value={kpis?.certificatesIssued ?? 0} />
              <StatTile label="Training Hours (Month)" value={kpis?.trainingHoursThisMonth ?? 0} />
              <StatTile label="Hours / Employee" value={kpis?.hoursPerEmployee ?? 0} hint="Last 6 months" />
            </div>
          </SectionCard>
          <SectionCard title="Outcomes (§42)">
            <div className="grid grid-cols-2 gap-2">
              <StatTile tone={higher(kpis?.completionPct)} label="Completion" value={`${kpis?.completionPct ?? 0}%`} />
              <StatTile tone={higher(kpis?.coveragePct)} label="Coverage" value={`${kpis?.coveragePct ?? 0}%`} />
              <StatTile tone={higher(kpis?.attendancePct, 90, 75)} label="Attendance" value={`${kpis?.attendancePct ?? 0}%`} />
              <StatTile tone={higher(kpis?.assessmentPassPct)} label="Assessment Pass" value={`${kpis?.assessmentPassPct ?? 0}%`} />
              <StatTile tone={higher(kpis?.avgAssessmentScore, 70, 50)} label="Avg Assessment Score" value={`${kpis?.avgAssessmentScore ?? 0}%`} />
              <StatTile label="Avg Improvement" value={kpis?.avgEffectivenessImprovement ?? 0} />
            </div>
          </SectionCard>
          <SectionCard title="Gaps & Compliance">
            <div className="grid grid-cols-2 gap-2">
              <StatTile label="Competency Ratings" value={kpis?.competencyGaps ?? 0} hint="Employee competency ratings on file" />
              <StatTile tone={lower(kpis?.competencyGapPct)} label="Competency Gap" value={`${kpis?.competencyGapPct ?? 0}%`} />
              <StatTile tone={lower(kpis?.skillGapPct)} label="Skill Gap" value={`${kpis?.skillGapPct ?? 0}%`} />
              <StatTile tone={higher(kpis?.gapClosurePct)} label="Gap Closure" value={`${kpis?.gapClosurePct ?? 0}%`} />
              <StatTile tone={queue(kpis?.mandatoryPending)} label="Mandatory Pending" value={kpis?.mandatoryPending ?? 0} />
              <StatTile tone={queue(kpis?.feedbackPending)} label="Feedback Pending" value={kpis?.feedbackPending ?? 0} />
            </div>
          </SectionCard>
          {online && (
            <>
              <SectionCard title="Online Courses">
                <div className="grid grid-cols-2 gap-2">
                  <StatTile label="Published Courses" value={online.coursesPublished} />
                  <StatTile label="Active Enrolments" value={online.enrolActive} />
                  <StatTile label="In Progress" value={online.enrolInProgress} />
                  <StatTile tone={queue(online.enrolOverdue, 5)} label="Overdue" value={online.enrolOverdue} />
                  <StatTile label="Completed This Month" value={online.coursesCompletedThisMonth} />
                  <StatTile label="Online Hours (Month)" value={online.onlineHoursThisMonth} hint="Video played + time in tests" />
                </div>
              </SectionCard>
              <SectionCard title="Skill Matrix">
                <div className="grid grid-cols-2 gap-2">
                  <StatTile tone={higher(online.skillsMetPct)} label="At Job Level" value={`${online.skillsMetPct}%`} />
                  <StatTile tone={queue(online.skillGapsOpen, 20)} label="Open Skill Gaps" value={online.skillGapsOpen} />
                  <StatTile tone={queue(online.skillsSinglePerson, 5)} label="Only One Person" value={online.skillsSinglePerson} hint="Skills only one person meets" />
                  <StatTile tone={queue(online.skillLevelsExpiringSoon)} label="Expiring (30 days)" value={online.skillLevelsExpiringSoon} />
                  <StatTile tone={queue(online.skillLevelsExpired, 1)} label="Expired Levels" value={online.skillLevelsExpired} />
                </div>
              </SectionCard>
              <SectionCard title="Reviews & Sign-off">
                <div className="grid grid-cols-2 gap-2">
                  <StatTile tone={queue(online.testReviewsPending)} label="Test Results to Review" value={online.testReviewsPending} hint="Approvals → Learning → Test Review" />
                  <StatTile tone={queue(online.signOffsPending)} label="Practical Sign-offs" value={online.signOffsPending} hint="Approvals → Learning → Practical Sign-off" />
                </div>
              </SectionCard>
              <SectionCard title="Learning Paths">
                <div className="grid grid-cols-2 gap-2">
                  <StatTile label="Published Paths" value={online.pathsActive} />
                  <StatTile label="Learners on Paths" value={online.pathLearners} />
                </div>
              </SectionCard>
              <SectionCard title="Automation & Appraisal">
                <div className="grid grid-cols-2 gap-2">
                  <StatTile label="Auto-assigned (Month)" value={online.autoAssignedThisMonth} hint="Courses + classroom needs" />
                  <StatTile label="Appraisal Needs Open" value={online.appraisalNeedsOpen} />
                  <StatTile label="…as Skill Gaps" value={online.appraisalSkillNeeds} hint="Linked in Performance Link" />
                </div>
              </SectionCard>
            </>
          )}
          <SectionCard title="Budget">
            <div className="grid grid-cols-2 gap-2">
              <StatTile label="Est. Cost YTD" value={kpis?.estimatedCostYtd ?? 0} hint="Program estimated cost × sessions completed this year" />
              <StatTile tone={(kpis?.budgetUtilizationPct ?? 0) > 100 ? 'bad' : (kpis?.budgetUtilizationPct ?? 0) > 90 ? 'warn' : 'good'} label="Budget Utilization" value={`${kpis?.budgetUtilizationPct ?? 0}%`} hint={kpis && kpis.budgetUtilizationPct > 90 ? 'Over 90% used' : 'Within budget'} />
            </div>
          </SectionCard>
        </div>
      )}

      {/* ── Analytics: the full chart library, unchanged ── */}
      {tab === 'analytics' && charts && (
        <div className="grid gap-4 md:grid-cols-2">
          <SectionCard title="Sessions per Month">
            <MiniBarChart
              data={charts.monthly.map((m) => ({ label: m.month, values: [m.scheduled, m.completed] }))}
              series={[{ name: 'Scheduled', color: 'var(--primary)' }, { name: 'Completed', color: 'var(--color-success)' }]}
            />
          </SectionCard>
          <SectionCard title="Training Hours per Month">
            <MiniBarChart
              data={charts.monthly.map((m) => ({ label: m.month, values: [m.hours] }))}
              series={[{ name: 'Hours', color: 'var(--color-info)' }]}
            />
          </SectionCard>
          <SectionCard title="Training Cost per Month (₹)">
            <MiniBarChart
              data={charts.costByMonth.map((m) => ({ label: m.month, values: [m.cost] }))}
              series={[{ name: 'Cost', color: 'var(--color-warning)' }]}
            />
          </SectionCard>
          <SectionCard title="Department-wise Training">
            <DonutChart data={charts.byDepartment} />
          </SectionCard>
          <SectionCard title="Category-wise Training">
            <DonutChart data={charts.byCategory} />
          </SectionCard>
          <SectionCard title="Mandatory vs Optional Nominations">
            <DonutChart data={charts.mandatoryVsOptional} />
          </SectionCard>
          <SectionCard title="Pre vs Post Score (avg %)">
            <MiniBarChart
              data={charts.preVsPost.map((p) => ({ label: p.name, values: [p.value] }))}
              series={[{ name: 'Avg Score', color: 'var(--primary)' }]}
            />
          </SectionCard>
          <SectionCard title="Skill Proficiency Distribution">
            <DonutChart data={charts.skillDistribution} />
          </SectionCard>
          <SectionCard title="Effectiveness Trend (avg improvement by stage)">
            <MiniBarChart
              data={charts.effectivenessTrend.map((e) => ({ label: e.name, values: [e.value] }))}
              series={[{ name: 'Improvement', color: 'var(--color-success)' }]}
            />
          </SectionCard>
          <SectionCard title="Nominations by Status">
            <DonutChart data={charts.nominationsByStatus} />
          </SectionCard>
          <SectionCard title="Attendance Breakdown">
            <DonutChart data={charts.attendanceByStatus} />
          </SectionCard>
          <SectionCard title="Assessment Results">
            <DonutChart data={charts.assessmentResults} />
          </SectionCard>
          <SectionCard title="Effectiveness Ratings">
            <DonutChart data={charts.effectivenessByRating} />
          </SectionCard>
        </div>
      )}
      {tab === 'analytics' && !charts && loading && (
        <div className="flex justify-center py-10">
          <Spinner label="Loading analytics" />
        </div>
      )}
    </div>
  );
}
