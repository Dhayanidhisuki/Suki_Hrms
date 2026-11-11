/**
 * Recruitment Dashboard — where everyone stands right now. Stage counts and each
 * candidate's next action come from the same flow logic as the Overview
 * (lib/recruitment/flow.ts), so the two screens can never disagree.
 */

'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CalendarClock, Users } from 'lucide-react';
import { KPICard, KPIGrid, SectionCard, DataTable, StatusBadge, statusTone, type Column } from '@/components/ui';
import { FLOW_STAGES, flowStage, type CandidateFlow } from '@/lib/recruitment/flow';
import NextActionCell from './NextActionCell';

// Every live stage, the internship included (interns sit there instead of offer / joining).
const FLOW_STEPS = FLOW_STAGES.filter((s) => s.key !== 'closed');

interface StatsData {
  pipeline: { openPostings: number };
  velocity: { timeToHireDays: number; offerAcceptanceRate: number; pipelineAging: number; slaBreachCount: number };
}

interface JobPostingRow {
  id: number;
  title: string;
  status: string;
  department?: { name: string } | null;
  location?: { name: string; city: string | null } | null;
  _count?: { candidates: number };
}

interface CandidateRow {
  id: number;
  fullName: string;
  email: string;
  createdAt: string;
  jobPosting?: { title: string } | null;
  designation?: { name: string } | null;
  flow: CandidateFlow | null;
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase();
}

export default function DashboardClient() {
  const router = useRouter();
  const [stats, setStats] = useState<StatsData | null>(null);
  const [postings, setPostings] = useState<JobPostingRow[]>([]);
  const [candidates, setCandidates] = useState<CandidateRow[]>([]);
  const [stageCounts, setStageCounts] = useState<Record<string, number>>({});
  const [candidatesTotal, setCandidatesTotal] = useState(0);
  const [postingsTotal, setPostingsTotal] = useState(0);
  const [followUps, setFollowUps] = useState({ overdue: 0, today: 0 });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void Promise.all([
      fetch('/api/recruitment/dashboard-stats').then((r) => r.json()),
      fetch('/api/recruitment/job-postings?status=Open&limit=6').then((r) => r.json()),
      fetch('/api/recruitment/candidates?flow=1&limit=6').then((r) => r.json()),
      fetch('/api/recruitment/follow-ups?bucket=today&limit=1').then((r) => r.json()),
    ])
      .then(([s, jobs, cands, fu]) => {
        setStats(s);
        setPostings(jobs?.data ?? []);
        setPostingsTotal(jobs?.pagination?.total ?? (jobs?.data ?? []).length);
        setCandidates(cands?.data ?? []);
        setStageCounts(cands?.stageCounts ?? {});
        setCandidatesTotal(cands?.total ?? 0);
        setFollowUps({ overdue: fu?.counts?.overdue ?? 0, today: fu?.counts?.today ?? 0 });
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="p-4 text-sm" style={{ color: 'var(--text-muted)' }}>Loading dashboard...</div>;
  if (!stats) return null;

  const active = FLOW_STEPS.filter((s) => s.key !== 'employee').reduce((sum, s) => sum + (stageCounts[s.key] ?? 0), 0);

  const postingColumns: Column<JobPostingRow>[] = [
    { key: 'title', label: 'Job Title', className: 'font-medium' },
    { key: 'department', label: 'Department', render: (row) => row.department?.name ?? '—' },
    { key: 'location', label: 'Location', render: (row) => row.location?.city ?? row.location?.name ?? '—' },
    { key: 'applications', label: 'Applications', numeric: true, render: (row) => row._count?.candidates ?? 0 },
    { key: 'status', label: 'Status', render: (row) => <StatusBadge tone={statusTone(row.status)}>{row.status}</StatusBadge> },
  ];

  const candidateColumns: Column<CandidateRow>[] = [
    {
      key: 'fullName',
      label: 'Candidate',
      render: (row) => (
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold" style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}>
            {initials(row.fullName)}
          </span>
          <div className="min-w-0">
            <div className="truncate font-medium" style={{ color: 'var(--text-primary)' }}>{row.fullName}</div>
            <div className="truncate text-xs" style={{ color: 'var(--text-muted)' }}>{row.email}</div>
          </div>
        </div>
      ),
    },
    { key: 'position', label: 'Position', render: (row) => row.designation?.name ?? row.jobPosting?.title ?? '—' },
    {
      key: 'stage',
      label: 'Stage',
      render: (row) => {
        if (!row.flow) return '—';
        const g = flowStage(row.flow.stage);
        return (
          <div className="flex flex-col items-start gap-1">
            <StatusBadge tone={g.tone} dot>{g.label}</StatusBadge>
            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{row.flow.statusText}</span>
          </div>
        );
      },
    },
    { key: 'createdAt', label: 'Applied', render: (row) => new Date(row.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) },
    { key: 'next', label: 'Next Action', render: (row) => <NextActionCell flow={row.flow} /> },
  ];

  return (
    <div className="space-y-6">
      <KPIGrid columns={4}>
        <KPICard label="In Progress" value={active} subtitle="Candidates still moving through" icon={<Users size={18} />} tone="info" />
        <KPICard label="Employees Created" value={stageCounts.employee ?? 0} subtitle="Including those ready to convert" tone="success" />
        <KPICard label="Open Job Openings" value={stats.pipeline.openPostings} subtitle="Accepting applicants" tone="info" />
        <KPICard label="Follow-ups Due" value={followUps.today + followUps.overdue} subtitle={followUps.overdue > 0 ? `${followUps.overdue} overdue` : 'Today'} icon={<CalendarClock size={18} />} tone={followUps.overdue > 0 ? 'danger' : 'warning'} />
      </KPIGrid>

      <div className="card overflow-x-auto p-3">
        <div className="flex min-w-max gap-2">
          {FLOW_STEPS.map((s) => (
            <Link
              key={s.key}
              href="/recruitment/applicants?tab=overview"
              className="flex min-w-[92px] flex-1 flex-col items-center rounded-lg border px-3 py-2 transition hover:bg-[var(--bg-hover)]"
              style={{ borderColor: 'var(--border-main)' }}
            >
              <span className="text-lg font-bold" style={{ color: (stageCounts[s.key] ?? 0) > 0 ? 'var(--primary)' : 'var(--text-muted)' }}>{stageCounts[s.key] ?? 0}</span>
              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{s.label}</span>
            </Link>
          ))}
        </div>
      </div>

      <SectionCard
        title="Recent Candidates"
        count={candidatesTotal}
        actions={<Link href="/recruitment/applicants" className="text-xs font-medium hover:underline" style={{ color: 'var(--primary)' }}>View all</Link>}
        flush
      >
        <DataTable
          columns={candidateColumns}
          data={candidates}
          onRowClick={(row) => router.push(`/recruitment/applicants?tab=candidate-360&candidateId=${row.id}`)}
          emptyMessage="No candidates yet."
        />
      </SectionCard>

      <SectionCard
        title="Open Job Openings"
        count={postingsTotal}
        actions={<Link href="/recruitment/job-postings" className="text-xs font-medium hover:underline" style={{ color: 'var(--primary)' }}>View all</Link>}
        flush
      >
        <DataTable columns={postingColumns} data={postings} emptyMessage="No open job openings." onRowClick={() => router.push('/recruitment/job-postings')} />
      </SectionCard>

      <div>
        <h2 className="text-sm font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>How Hiring Is Going</h2>
        <div className="mt-2">
          <KPIGrid columns={3}>
            <KPICard label="Average Time to Hire" value={`${stats.velocity.timeToHireDays}d`} subtitle="Application to joining" />
            <KPICard label="Offer Acceptance" value={`${stats.velocity.offerAcceptanceRate}%`} subtitle="Accepted out of offers sent" />
            <KPICard label="Past Deadline" value={stats.velocity.slaBreachCount} subtitle="Stages over their SLA" />
          </KPIGrid>
        </div>
      </div>
    </div>
  );
}
