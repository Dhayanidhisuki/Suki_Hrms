/**
 * Applicant Pipeline tab — stage-wise candidate grid (BRD §5.2, §5.19).
 *
 * Stage pills above the grid carry live counts per pipeline stage and filter
 * it. Every row shows its stage and the one next step HR should take
 * (Call → Schedule → Evaluate → Verify → Select → Offer → Appointment →
 * Joining → Convert), which deep-links to the right tab with the candidate
 * preselected. Reject / Hold are quick actions with a reason prompt. Row
 * click opens Candidate 360°.
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, CheckCircle2, Eye, PauseCircle, XCircle } from 'lucide-react';
import { DataTable, RowAction, SearchableSelect, StatusBadge, StatusPillTabs, useToast, type Column, type StatusPillItem } from '@/components/ui';
import {
  STAGE_GROUPS,
  daysSince,
  isTerminalCode,
  nextStepFor,
  stageGroupByKey,
  stageGroupFor,
  type StageGroupKey,
} from './pipelineSteps';
import { useStageActions, type StatusOption } from './useStageActions';

interface OrgOption { id: number; name: string; code: string; }

interface CandidateRow {
  id: number;
  applicationNo: string;
  fullName: string;
  firstName: string;
  lastName: string;
  mobile: string;
  email: string;
  departmentId: number | null;
  designationId: number | null;
  currentStatusId: number | null;
  createdAt: string;
  updatedAt?: string;
  department?: OrgOption;
  designation?: OrgOption;
  currentStatus?: StatusOption;
  jobPosting?: { id: number; title: string };
  sourceChannel?: { id: number; channelName: string };
  hasPendingInterview?: boolean;
  latestOfferStatus?: string | null;
}

interface ApiResponse {
  data: CandidateRow[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

interface StatusCount { statusCode: string; stageCategory: string; count: number }

type StageFilter = 'all' | StageGroupKey;

export default function PipelineTab() {
  const router = useRouter();
  const toast = useToast();
  const [records, setRecords] = useState<CandidateRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = usePersistedState('search', '');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 0 });

  const [departments, setDepartments] = useState<OrgOption[]>([]);
  const [designations, setDesignations] = useState<OrgOption[]>([]);
  const [statuses, setStatuses] = useState<StatusOption[]>([]);
  const [statusCounts, setStatusCounts] = useState<StatusCount[]>([]);

  const [postings, setPostings] = useState<{ id: number; title: string }[]>([]);
  const [channels, setChannels] = useState<{ id: number; channelName: string }[]>([]);

  const [stage, setStage] = useState<StageFilter>('all');
  const [filterDept, setFilterDept] = usePersistedState('filterDept', '');
  const [filterDesig, setFilterDesig] = usePersistedState('filterDesig', '');
  const [filterPosting, setFilterPosting] = usePersistedState('filterPosting', '');
  const [filterSource, setFilterSource] = usePersistedState('filterSource', '');
  const [filterStatus, setFilterStatus] = usePersistedState('filterStatus', '');

  const loadCounts = useCallback(() => {
    fetch('/api/recruitment/dashboard-stats')
      .then((r) => r.json())
      .then((j) => setStatusCounts(j?.byStatus ?? []))
      .catch(() => setStatusCounts([]));
  }, []);

  useEffect(() => {
    Promise.all([
      fetch('/api/org-options?table=Department').then((r) => r.json()),
      fetch('/api/org-options?table=Designation').then((r) => r.json()),
      fetch('/api/masters/recruitment-status?limit=100').then((r) => r.json()),
      fetch('/api/recruitment/job-postings?limit=100').then((r) => r.json()),
      fetch('/api/masters/sourcing-channels?limit=100').then((r) => r.json()),
    ]).then(([depts, desigs, stats, posts, chans]) => {
      setDepartments(Array.isArray(depts) ? depts : []);
      setDesignations(Array.isArray(desigs) ? desigs : []);
      setStatuses(stats?.data ?? []);
      setPostings(posts?.data ?? []);
      setChannels(chans?.data ?? []);
    });
    loadCounts();
  }, [loadCounts]);

  /**
   * Status codes per stage group — the fixed map plus any custom master
   * statuses whose stageCategory lands in the group, so a status added in
   * the master still shows up under a pill.
   */
  const codesByGroup = useMemo(() => {
    const known = new Set(STAGE_GROUPS.flatMap((g) => g.statusCodes));
    const map = new Map<StageGroupKey, string[]>();
    for (const g of STAGE_GROUPS) {
      const extra = statuses
        .filter((s) => !known.has(s.statusCode) && g.categories.includes(s.stageCategory ?? ''))
        .map((s) => s.statusCode);
      map.set(g.key, [...g.statusCodes, ...extra]);
    }
    return map;
  }, [statuses]);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '20' });
      if (search) params.set('search', search);
      if (filterDept) params.set('departmentId', filterDept);
      if (filterDesig) params.set('designationId', filterDesig);
      if (filterPosting) params.set('jobPostingId', filterPosting);
      if (filterSource) params.set('sourceChannelId', filterSource);
      if (filterStatus) params.set('statusId', filterStatus);
      if (stage !== 'all') params.set('statusCodes', (codesByGroup.get(stage) ?? []).join(','));
      const res = await fetch(`/api/recruitment/candidates?${params}`);
      const json: ApiResponse = await res.json();
      setRecords(json.data ?? []);
      setPagination(json.pagination ?? { page: 1, limit: 20, total: 0, totalPages: 0 });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to fetch');
    } finally {
      setLoading(false);
    }
  }, [page, search, filterDept, filterDesig, filterPosting, filterSource, filterStatus, stage, codesByGroup, toast]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const { reject, hold } = useStageActions(statuses, () => { fetchData(); loadCounts(); });

  const pillItems = useMemo<StatusPillItem<StageFilter>[]>(() => {
    const total = statusCounts.reduce((sum, s) => sum + s.count, 0);
    const items: StatusPillItem<StageFilter>[] = [{ value: 'all', label: 'All', count: total }];
    for (const g of STAGE_GROUPS) {
      const count = statusCounts
        .filter((s) => stageGroupFor(s.statusCode, s.stageCategory).key === g.key)
        .reduce((sum, s) => sum + s.count, 0);
      items.push({ value: g.key, label: g.label, count, tone: g.tone });
    }
    return items;
  }, [statusCounts]);

  const deptOptions = useMemo(() => departments.map((d) => ({ label: `${d.code} — ${d.name}`, value: d.id })), [departments]);
  const desigOptions = useMemo(() => designations.map((d) => ({ label: `${d.code} — ${d.name}`, value: d.id })), [designations]);
  const postingOptions = useMemo(() => postings.map((p) => ({ label: p.title, value: p.id })), [postings]);
  const sourceOptions = useMemo(() => channels.map((c) => ({ label: c.channelName, value: c.id })), [channels]);
  const statusOptions = useMemo(() => {
    const codes = stage === 'all' ? null : new Set(codesByGroup.get(stage) ?? []);
    return statuses
      .filter((s) => !codes || codes.has(s.statusCode))
      .map((s) => ({ label: s.statusName, value: s.id }));
  }, [statuses, stage, codesByGroup]);

  const open360 = (id: number) => router.push(`/recruitment/applicants?tab=candidate-360&candidateId=${id}`);

  const columns: Column<CandidateRow>[] = [
    { key: 'applicationNo', label: 'App No', sortable: true, className: 'font-medium whitespace-nowrap' },
    {
      key: 'fullName',
      label: 'Candidate',
      sortable: true,
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-medium" style={{ color: 'var(--text-primary)' }}>{row.fullName}</p>
          <p className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>{row.mobile} · {row.email}</p>
        </div>
      ),
    },
    {
      key: 'designation',
      label: 'Position',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate" style={{ color: 'var(--text-primary)' }}>{row.designation?.name ?? '—'}</p>
          <p className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {row.department?.name ?? '—'}{row.jobPosting ? ` · ${row.jobPosting.title}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'currentStatus',
      label: 'Stage',
      render: (row) => {
        const s = row.currentStatus;
        if (!s) return <span style={{ color: 'var(--text-muted)' }}>—</span>;
        const group = stageGroupFor(s.statusCode, s.stageCategory);
        return (
          <div className="flex flex-col items-start gap-1">
            <StatusBadge tone={group.tone === 'default' ? 'info' : group.tone} dot>{group.label}</StatusBadge>
            <span className="rounded-full px-2 py-0.5 text-[11px] font-medium" style={{ backgroundColor: (s.color ?? '#6b7280') + '20', color: s.color ?? '#6b7280' }}>
              {s.statusName}
            </span>
          </div>
        );
      },
    },
    {
      key: 'createdAt',
      label: 'Applied',
      sortable: true,
      render: (row) => {
        const days = daysSince(row.createdAt);
        return (
          <div className="whitespace-nowrap">
            <p style={{ color: 'var(--text-primary)' }}>{new Date(row.createdAt).toLocaleDateString()}</p>
            {days !== null && (
              <p className="text-[11px]" style={{ color: days > 14 ? 'var(--color-danger)' : 'var(--text-muted)' }}>
                {days === 0 ? 'today' : `${days} day${days === 1 ? '' : 's'} ago`}
              </p>
            )}
          </div>
        );
      },
    },
  ];

  const renderActions = (row: CandidateRow) => {
    const code = row.currentStatus?.statusCode;
    const next = nextStepFor(code, row.id, { hasPendingInterview: row.hasPendingInterview, latestOfferStatus: row.latestOfferStatus });
    const terminal = isTerminalCode(code);
    const done = code === 'EMPLOYEE_CREATED';
    return (
      <div className="flex items-center gap-1.5">
        {next ? (
          <div className="flex flex-col items-start">
            <Link
              href={next.primary.href}
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-semibold text-white transition hover:opacity-90"
              style={{ backgroundColor: 'var(--primary)' }}
            >
              {next.primary.label}
              <ArrowRight size={12} />
            </Link>
            {next.secondary && (
              <Link href={next.secondary.href} className="mt-0.5 whitespace-nowrap text-[11px] hover:underline" style={{ color: 'var(--text-muted)' }}>
                or {next.secondary.label.toLowerCase()}
              </Link>
            )}
          </div>
        ) : done ? (
          <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium" style={{ color: 'var(--color-success, #16a34a)' }}>
            <CheckCircle2 size={14} /> Employee created
          </span>
        ) : (
          <span className="whitespace-nowrap text-xs" style={{ color: 'var(--text-muted)' }}>
            {terminal ? 'Closed' : 'No next step'}
          </span>
        )}
        <RowAction label="View 360°" onClick={() => open360(row.id)}><Eye size={15} /></RowAction>
        {!terminal && !done && (
          <>
            <RowAction label="Put on hold" onClick={() => hold(row)}><PauseCircle size={15} /></RowAction>
            <RowAction label="Reject" tone="danger" onClick={() => reject(row)}><XCircle size={15} /></RowAction>
          </>
        )}
      </div>
    );
  };

  const activeGroup = stage === 'all' ? null : stageGroupByKey(stage);
  const anyFilter = filterDept || filterDesig || filterPosting || filterSource || filterStatus;

  return (
    <div className="space-y-4">
      <StatusPillTabs
        items={pillItems}
        value={stage}
        onChange={(v) => { setStage(v); setFilterStatus(''); setPage(1); }}
        idPrefix="pipeline-stage"
        size="md"
      />

      <DataTable
        columns={columns}
        data={records}
        pagination={pagination}
        loading={loading}
        searchValue={search}
        searchPlaceholder="Search application no, name, mobile, email..."
        onSearchChange={(v) => { setSearch(v); setPage(1); }}
        onPageChange={setPage}
        onRowClick={(row) => open360(row.id)}
        renderRowActions={renderActions}
        emptyMessage={activeGroup ? `No candidates in the ${activeGroup.label} stage.` : 'No candidates yet — register one on the New Applicant tab.'}
        filters={
          <>
            <div className="min-w-[180px]">
              <SearchableSelect
                value={filterDept}
                options={deptOptions}
                onChange={(v) => { setFilterDept(String(v)); setPage(1); }}
                placeholder="Department"
              />
            </div>
            <div className="min-w-[180px]">
              <SearchableSelect
                value={filterDesig}
                options={desigOptions}
                onChange={(v) => { setFilterDesig(String(v)); setPage(1); }}
                placeholder="Designation"
              />
            </div>
            <div className="min-w-[180px]">
              <SearchableSelect
                value={filterPosting}
                options={postingOptions}
                onChange={(v) => { setFilterPosting(String(v)); setPage(1); }}
                placeholder="Job Posting"
              />
            </div>
            <div className="min-w-[160px]">
              <SearchableSelect
                value={filterSource}
                options={sourceOptions}
                onChange={(v) => { setFilterSource(String(v)); setPage(1); }}
                placeholder="Source"
              />
            </div>
            <div className="min-w-[180px]">
              <SearchableSelect
                value={filterStatus}
                options={statusOptions}
                onChange={(v) => { setFilterStatus(String(v)); setPage(1); }}
                placeholder={activeGroup ? `Status in ${activeGroup.label}` : 'Status'}
              />
            </div>
            {anyFilter && (
              <button
                type="button"
                onClick={() => { setFilterDept(''); setFilterDesig(''); setFilterPosting(''); setFilterSource(''); setFilterStatus(''); setPage(1); }}
                className="rounded-lg border px-4 py-2 text-sm font-medium transition hover:opacity-80"
                style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
              >
                Clear
              </button>
            )}
          </>
        }
      />
    </div>
  );
}
