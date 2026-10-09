/**
 * Recruitment Dashboard — real data from /api/recruitment/dashboard-stats,
 * /api/recruitment/job-postings and /api/recruitment/candidates.
 * BRD §5.1, §10.5.
 */

'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { KPICard, KPIGrid, SectionCard, DataTable, type Column } from '@/components/ui';
import Icon from '@/components/layout/NavIcons';

interface DashboardData {
  pipeline: {
    totalApplicants: number;
    newApplicants: number;
    callPending: number;
    interviewScheduled: number;
    evaluationPending: number;
    docVerification: number;
    selected: number;
    offerReleased: number;
    joined: number;
    rejected: number;
    openPostings: number;
  };
  byStatus: Array<{ statusCode: string; statusName: string; stageCategory: string; color: string | null; count: number }>;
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
  currentStatus?: { statusName: string; color: string | null } | null;
}

const JOB_STATUS_TONE: Record<string, { bg: string; fg: string }> = {
  Open: { bg: 'var(--color-success-bg)', fg: 'var(--color-success-text)' },
  Pending: { bg: 'var(--color-warning-bg)', fg: 'var(--color-warning-text)' },
  Rejected: { bg: 'var(--color-danger-bg)', fg: 'var(--color-danger-text)' },
  Closed: { bg: 'var(--bg-subtle)', fg: 'var(--text-muted)' },
};

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase();
}

export default function DashboardClient() {
  const router = useRouter();
  const [data, setData] = useState<DashboardData | null>(null);
  const [postings, setPostings] = useState<JobPostingRow[]>([]);
  const [candidates, setCandidates] = useState<CandidateRow[]>([]);
  // Real totals from pagination — the lists themselves are capped at 6.
  const [postingsTotal, setPostingsTotal] = useState(0);
  const [candidatesTotal, setCandidatesTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      fetch('/api/recruitment/dashboard-stats').then((r) => r.json()),
      fetch('/api/recruitment/job-postings?status=Open&limit=6').then((r) => r.json()),
      fetch('/api/recruitment/candidates?limit=6').then((r) => r.json()),
    ])
      .then(([stats, jobs, cands]) => {
        setData(stats);
        setPostings(jobs?.data ?? []);
        setCandidates(cands?.data ?? []);
        setPostingsTotal(jobs?.pagination?.total ?? (jobs?.data ?? []).length);
        setCandidatesTotal(cands?.pagination?.total ?? (cands?.data ?? []).length);
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="p-4 text-sm" style={{ color: 'var(--text-muted)' }}>Loading dashboard...</div>;
  if (!data) return null;

  const p = data.pipeline;
  const screening = data.byStatus.filter((s) => s.stageCategory === 'Screening' && s.statusCode !== 'REJECTED' && s.statusCode !== 'ON_HOLD' && s.statusCode !== 'WITHDRAWN' && s.statusCode !== 'CANCELLED').reduce((sum, s) => sum + s.count, 0);

  const PIPELINE_CARDS = [
    { label: 'Applied', value: p.totalApplicants, icon: 'employee' as const, tone: 'info' as const },
    { label: 'Screening', value: screening, icon: 'filter' as const, tone: 'default' as const },
    { label: 'Interview', value: p.interviewScheduled, icon: 'calendar' as const, tone: 'default' as const },
    { label: 'Offer', value: p.offerReleased, icon: 'award' as const, tone: 'default' as const },
    { label: 'Hired', value: p.joined, icon: 'check' as const, tone: 'success' as const },
  ];

  const METRIC_CARDS = [
    { label: 'Time-to-Hire (Avg)', value: `${data.velocity.timeToHireDays}d`, subtitle: 'Application → Joined' },
    { label: 'Offer Acceptance Rate', value: `${data.velocity.offerAcceptanceRate}%`, subtitle: 'Accepted / offers sent' },
    { label: 'Open Postings', value: p.openPostings, subtitle: 'Active job postings' },
    { label: 'SLA Breach Count', value: data.velocity.slaBreachCount, subtitle: 'Stages past deadline' },
  ];

  const categories = ['Screening', 'Interview', 'Verification', 'Selection', 'Offer', 'Joining'];
  const byCategory = categories.map((cat) => ({
    category: cat,
    items: data.byStatus.filter((s) => s.stageCategory === cat && s.count > 0),
  }));

  const postingColumns: Column<JobPostingRow>[] = [
    { key: 'title', label: 'Job Title', className: 'font-medium' },
    { key: 'department', label: 'Department', render: (row) => row.department?.name ?? '—' },
    { key: 'location', label: 'Location', render: (row) => row.location?.city ?? row.location?.name ?? '—' },
    { key: 'applications', label: 'Applications', numeric: true, render: (row) => row._count?.candidates ?? 0 },
    {
      key: 'status',
      label: 'Status',
      render: (row) => {
        const tone = JOB_STATUS_TONE[row.status] ?? JOB_STATUS_TONE.Closed;
        return (
          <span className="rounded-full px-2 py-0.5 text-xs font-medium" style={{ backgroundColor: tone.bg, color: tone.fg }}>
            {row.status}
          </span>
        );
      },
    },
  ];

  const candidateColumns: Column<CandidateRow>[] = [
    {
      key: 'fullName',
      label: 'Candidate',
      render: (row) => (
        <div className="flex items-center gap-2">
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
            style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}
          >
            {initials(row.fullName)}
          </span>
          <div className="min-w-0">
            <div className="truncate font-medium" style={{ color: 'var(--text-primary)' }}>{row.fullName}</div>
            <div className="truncate text-xs" style={{ color: 'var(--text-muted)' }}>{row.email}</div>
          </div>
        </div>
      ),
    },
    { key: 'position', label: 'Position', render: (row) => row.jobPosting?.title ?? '—' },
    {
      key: 'stage',
      label: 'Stage',
      render: (row) => {
        const s = row.currentStatus;
        if (!s) return '—';
        return (
          <span className="rounded-full px-2 py-0.5 text-xs font-medium" style={{ backgroundColor: (s.color ?? '#6b7280') + '20', color: s.color ?? '#6b7280' }}>
            {s.statusName}
          </span>
        );
      },
    },
    { key: 'createdAt', label: 'Applied Date', render: (row) => new Date(row.createdAt).toLocaleDateString() },
  ];

  return (
    <div className="space-y-6">
      <KPIGrid columns={4}>
        {PIPELINE_CARDS.map((c) => (
          <KPICard key={c.label} label={c.label} value={c.value} icon={<Icon name={c.icon} />} tone={c.tone === 'default' ? 'info' : c.tone} />
        ))}
      </KPIGrid>

      <SectionCard
        title="Open Job Positions"
        count={postingsTotal}
        actions={
          <Link href="/recruitment/job-postings" className="text-xs font-medium hover:underline" style={{ color: 'var(--primary)' }}>
            View all
          </Link>
        }
        flush
      >
        <DataTable
          columns={postingColumns}
          data={postings}
          emptyMessage="No open job positions."
          renderRowActions={() => (
            <button
              onClick={() => router.push('/recruitment/job-postings')}
              className="text-xs font-medium hover:underline"
              style={{ color: 'var(--primary)' }}
            >
              View
            </button>
          )}
        />
      </SectionCard>

      <SectionCard
        title="Recent Candidates"
        count={candidatesTotal}
        actions={
          <Link href="/recruitment/applicants" className="text-xs font-medium hover:underline" style={{ color: 'var(--primary)' }}>
            View all
          </Link>
        }
        flush
      >
        <DataTable
          columns={candidateColumns}
          data={candidates}
          emptyMessage="No candidates yet."
          renderRowActions={(row) => (
            <div className="flex items-center gap-3">
              <Link href="/recruitment/interviews?tab=scheduling" className="text-xs font-medium hover:underline" style={{ color: 'var(--primary)' }}>
                Schedule Interview
              </Link>
              <Link
                href={`/recruitment/applicants?tab=candidate-360&candidateId=${row.id}`}
                className="text-xs font-medium hover:underline"
                style={{ color: 'var(--text-muted)' }}
              >
                View Profile
              </Link>
            </div>
          )}
        />
      </SectionCard>

      <div>
        <h2 className="text-sm font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
          Velocity metrics
        </h2>
        <div className="mt-2">
          <KPIGrid columns={4}>
            {METRIC_CARDS.map((c) => (
              <KPICard key={c.label} label={c.label} value={c.value} subtitle={c.subtitle} />
            ))}
          </KPIGrid>
        </div>
      </div>

      {byCategory.some((c) => c.items.length > 0) && (
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            Candidates by stage
          </h2>
          <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {byCategory.map((cat) => (
              <div key={cat.category} className="card p-3">
                <h3 className="text-xs font-semibold uppercase" style={{ color: 'var(--text-muted)' }}>{cat.category}</h3>
                <div className="mt-2 space-y-1">
                  {cat.items.length === 0 ? (
                    <span className="text-xs" style={{ color: 'var(--text-muted)' }}>—</span>
                  ) : (
                    cat.items.map((s) => (
                      <div key={s.statusCode} className="flex items-center justify-between text-xs">
                        <span style={{ color: 'var(--text-primary)' }}>{s.statusName}</span>
                        <span className="font-semibold" style={{ color: s.color ?? 'var(--primary)' }}>{s.count}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
