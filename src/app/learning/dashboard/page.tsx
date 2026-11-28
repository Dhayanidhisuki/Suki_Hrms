'use client';

import { useState, useEffect } from 'react';
import { Alert, MiniBarChart, DonutChart, PageHeader, SectionCard, Spinner, Tabs } from '@/components/ui';
import type { ActivitySeries, DesignationLevels } from '@/lib/learning/dashboardExtras';
import SummaryCards from '@/components/learning/dashboard/SummaryCards';
import DesignationSkillLevels from '@/components/learning/dashboard/DesignationSkillLevels';
import LearningActivity from '@/components/learning/dashboard/LearningActivity';
import CourseProgress, { type CourseProgressRow } from '@/components/learning/dashboard/CourseProgress';
import UpcomingSessions, { type UpcomingSession } from '@/components/learning/dashboard/UpcomingSessions';
import { SkeletonBlock } from '@/components/learning/dashboard/parts';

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

/** Small attention chip — a quieter alternative to a full KPI card. */
function AttentionChip({ label, value, tone }: { label: string; value: number; tone: 'warn' | 'info' | 'ok' }) {
  const colors = {
    warn: { bg: 'var(--color-warning-bg)', fg: 'var(--color-warning-text)' },
    info: { bg: 'var(--color-info-bg)', fg: 'var(--color-info-text)' },
    ok: { bg: 'var(--color-success-bg)', fg: 'var(--color-success-text)' },
  }[tone];
  return (
    <div className="flex items-center justify-between gap-4 rounded-lg px-3 py-2 text-sm" style={{ backgroundColor: colors.bg, color: colors.fg }}>
      <span>{label}</span>
      <span className="font-semibold">{value}</span>
    </div>
  );
}

export default function TrainingDashboardPage() {
  const [kpis, setKpis] = useState<Kpis | null>(null);
  const [online, setOnline] = useState<Online | null>(null);
  const [charts, setCharts] = useState<Charts | null>(null);
  const [upcoming, setUpcoming] = useState<ScheduleRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<DashTab>('overview');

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

  // Mandatory PENDING nominations are already inside nominationsPending, so
  // only the mandatory ones past approval are added here — no double count.
  const mandatoryApprovedPending = kpis?.mandatoryPendingPostApproval ?? 0;

  return (
    <div className="space-y-5">
      {/* Friendly header */}
      <PageHeader
        eyebrow="Learning"
        title="Learning Dashboard"
        description="Training health at a glance — switch tabs for full metrics and analytics."
      />

      {error && <Alert tone="danger">{error}</Alert>}

      {/* Summary cards — skills at job level, online learners, classroom nominees, test scores */}
      <SummaryCards data={online} loading={loading} />

      {/* Quiet attention strip — actionable items as small chips, not big cards */}
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <AttentionChip label="Pending TNA requests" value={kpis?.tnaPending ?? 0} tone="warn" />
        <AttentionChip label="Nominations awaiting approval" value={kpis?.nominationsPending ?? 0} tone="warn" />
        <AttentionChip label="Feedback forms pending" value={kpis?.feedbackPending ?? 0} tone="warn" />
        <AttentionChip label="Mandatory training pending (approved)" value={mandatoryApprovedPending} tone="warn" />
        <AttentionChip label="Overdue online courses" value={online?.enrolOverdue ?? 0} tone="warn" />
        <AttentionChip label="Test results to review" value={online?.testReviewsPending ?? 0} tone="warn" />
        <AttentionChip label="Practical sign-offs waiting" value={online?.signOffsPending ?? 0} tone="warn" />
        <AttentionChip label="Skill levels expiring (30 days)" value={online?.skillLevelsExpiringSoon ?? 0} tone="info" />
      </div>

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

      {/* ── Overview: skills by designation, learning activity, course progress, next sessions ── */}
      {tab === 'overview' && (
        loading && !online ? (
          <div className="grid gap-4 lg:grid-cols-2">
            {[0, 1, 2, 3].map((i) => <SkeletonBlock key={i} className="h-64" />)}
          </div>
        ) : (
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <DesignationSkillLevels rows={online?.designationLevels ?? []} />
            <LearningActivity activity={online?.activity ?? null} />
            <CourseProgress rows={online?.courseProgress ?? []} />
            <UpcomingSessions rows={upcoming} />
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
              series={[{ name: 'Scheduled', color: '#6366f1' }, { name: 'Completed', color: '#22c55e' }]}
            />
          </SectionCard>
          <SectionCard title="Training Hours per Month">
            <MiniBarChart
              data={charts.monthly.map((m) => ({ label: m.month, values: [m.hours] }))}
              series={[{ name: 'Hours', color: '#0ea5e9' }]}
            />
          </SectionCard>
          <SectionCard title="Training Cost per Month (₹)">
            <MiniBarChart
              data={charts.costByMonth.map((m) => ({ label: m.month, values: [m.cost] }))}
              series={[{ name: 'Cost', color: '#f59e0b' }]}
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
              series={[{ name: 'Avg Score', color: '#8b5cf6' }]}
            />
          </SectionCard>
          <SectionCard title="Skill Proficiency Distribution">
            <DonutChart data={charts.skillDistribution} />
          </SectionCard>
          <SectionCard title="Effectiveness Trend (avg improvement by stage)">
            <MiniBarChart
              data={charts.effectivenessTrend.map((e) => ({ label: e.name, values: [e.value] }))}
              series={[{ name: 'Improvement', color: '#10b981' }]}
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
