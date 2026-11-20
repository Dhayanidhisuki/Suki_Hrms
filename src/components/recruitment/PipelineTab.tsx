/**
 * Applicants > Overview — every candidate, the stage they are at, and the one
 * next action. Adding an applicant (one at a time or by Excel) happens here.
 * Stage and next action come from the candidate's real records
 * (lib/recruitment/flow.ts), so what a row says always matches what happened.
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { usePageSize } from '@/hooks/usePageSize';
import { useRouter, useSearchParams } from 'next/navigation';
import { CalendarPlus, Eye, PauseCircle, Pencil, Plus, RotateCcw, Trash2, Upload, XCircle } from 'lucide-react';
import { Button, DataTable, RowAction, SearchableSelect, StatusBadge, StatusPillTabs, useConfirm, useToast, type Column, type StatusPillItem } from '@/components/ui';
import ResetFiltersButton from '@/components/ui/ResetFiltersButton';
import { FLOW_STAGES, flowStage, type CandidateFlow, type FlowStageKey } from '@/lib/recruitment/flow';
import ApplicantFormDialog, { type ApplicantInitial } from './ApplicantFormDialog';
import BulkUploadDialog from './BulkUploadDialog';
import { AddFollowUpDialog } from './FollowUpDialog';
import NextActionCell from './NextActionCell';
import { useRecruitmentAccess } from './useRecruitmentAccess';
import { useStageActions, type StatusOption } from './useStageActions';

interface OrgOption { id: number; name: string; code: string }

interface CandidateRow extends ApplicantInitial {
  applicationNo: string;
  fullName: string;
  createdAt: string;
  department?: OrgOption | null;
  designation?: OrgOption | null;
  jobPosting?: { id: number; title: string } | null;
  sourceChannel?: { id: number; channelName: string } | null;
  currentStatus?: StatusOption | null;
  flow: CandidateFlow | null;
  nextFollowUp: { dueDate: string; type: string } | null;
}

type StageFilter = 'all' | FlowStageKey;

const pillTone: Record<string, StatusPillItem<StageFilter>['tone']> = { info: 'default', warning: 'warning', success: 'success', neutral: 'neutral' };

const daysAgo = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));
const fmtDay = (d: string) => new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' });

export default function PipelineTab() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();
  const { confirm, prompt } = useConfirm();
  const { can, loaded: accessLoaded } = useRecruitmentAccess();

  const [records, setRecords] = useState<CandidateRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = usePersistedState('search', '');
  const [page, setPage] = useState(1);
  const pager = usePageSize(20, 'pipeline');
  const [pagination, setPagination] = useState({ page: 1, limit: pager.limit, total: 0, totalPages: 0 });
  const [stageCounts, setStageCounts] = useState<Record<string, number>>({});
  const [totalCount, setTotalCount] = useState(0);

  const [departments, setDepartments] = useState<OrgOption[]>([]);
  const [designations, setDesignations] = useState<OrgOption[]>([]);
  const [statuses, setStatuses] = useState<StatusOption[]>([]);
  const [postings, setPostings] = useState<{ id: number; title: string }[]>([]);
  const [channels, setChannels] = useState<{ id: number; channelName: string }[]>([]);

  const [stage, setStage] = useState<StageFilter>('all');
  const [filterDept, setFilterDept] = usePersistedState('filterDept', '');
  const [filterDesig, setFilterDesig] = usePersistedState('filterDesig', '');
  const [filterPosting, setFilterPosting] = usePersistedState('filterPosting', '');
  const [filterSource, setFilterSource] = usePersistedState('filterSource', '');
  const [filterExperience, setFilterExperience] = usePersistedState('filterExperience', '');

  // ?add=1 opens the dialog directly (old "New Applicant" links land here).
  const [adding, setAdding] = useState(false);
  const openOnLoad = searchParams.get('add') === '1';
  // After mount: a dialog open on the first render would not match the server's HTML.
  useEffect(() => { if (openOnLoad) setAdding(true); }, [openOnLoad]);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [editing, setEditing] = useState<CandidateRow | null>(null);
  const [followUpFor, setFollowUpFor] = useState<CandidateRow | null>(null);

  useEffect(() => {
    void Promise.all([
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
  }, []);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ flow: '1', page: String(page), limit: String(pager.limit) });
      if (search) params.set('search', search);
      if (filterDept) params.set('departmentId', filterDept);
      if (filterDesig) params.set('designationId', filterDesig);
      if (filterPosting) params.set('jobPostingId', filterPosting);
      if (filterSource) params.set('sourceChannelId', filterSource);
      if (filterExperience) params.set('experienceType', filterExperience);
      if (stage !== 'all') params.set('stage', stage);
      const res = await fetch(`/api/recruitment/candidates?${params}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Could not load applicants');
      setRecords(json.data ?? []);
      setPagination(json.pagination ?? { page: 1, limit: pager.limit, total: 0, totalPages: 0 });
      setStageCounts(json.stageCounts ?? {});
      setTotalCount(json.total ?? 0);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not load applicants');
    } finally {
      setLoading(false);
    }
  }, [page, pager.limit, search, filterDept, filterDesig, filterPosting, filterSource, filterExperience, stage, toast]);

  useEffect(() => { void fetchData(); }, [fetchData]);

  const { reject, hold } = useStageActions(statuses, () => { void fetchData(); });

  const resume = async (row: CandidateRow, label: string) => {
    const remarks = await prompt({
      title: `${label} ${row.fullName}?`,
      message: 'They go back to the stage they were at before being closed.',
      placeholder: 'Reason (optional)',
      confirmLabel: label,
      multiline: true,
    });
    if (remarks === null) return;
    const res = await fetch(`/api/recruitment/candidates/${row.id}/resume`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ remarks }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) { toast.error(json.error ?? 'Could not reopen'); return; }
    toast.success(`${row.fullName} is back in the pipeline`);
    void fetchData();
  };

  const remove = async (row: CandidateRow) => {
    const ok = await confirm({
      title: `Delete ${row.fullName}?`,
      message: `${row.applicationNo} will be removed from Recruitment, and any open interview, offer or follow-up for them will be closed. This is logged.`,
      confirmLabel: 'Delete Applicant',
      tone: 'danger',
    });
    if (!ok) return;
    const res = await fetch(`/api/recruitment/candidates/${row.id}`, { method: 'DELETE' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) { toast.error(json.error ?? 'Could not delete'); return; }
    toast.success(json.message ?? 'Applicant deleted');
    void fetchData();
  };

  const pillItems = useMemo<StatusPillItem<StageFilter>[]>(() => [
    { value: 'all', label: 'All', count: totalCount },
    ...FLOW_STAGES.map((g) => ({ value: g.key, label: g.label, count: stageCounts[g.key] ?? 0, tone: pillTone[g.tone] })),
  ], [stageCounts, totalCount]);

  const deptOptions = useMemo(() => departments.map((d) => ({ label: `${d.code} — ${d.name}`, value: d.id })), [departments]);
  const desigOptions = useMemo(() => designations.map((d) => ({ label: `${d.code} — ${d.name}`, value: d.id })), [designations]);
  const postingOptions = useMemo(() => postings.map((p) => ({ label: p.title, value: p.id })), [postings]);
  const sourceOptions = useMemo(() => channels.map((c) => ({ label: c.channelName, value: c.id })), [channels]);

  const open360 = (id: number) => router.push(`/recruitment/applicants?tab=candidate-360&candidateId=${id}`);

  const columns: Column<CandidateRow>[] = [
    {
      key: 'fullName',
      label: 'Candidate',
      render: (row) => (
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 truncate font-medium" style={{ color: 'var(--text-primary)' }}>
            {row.fullName}
            {row.experienceType && <StatusBadge size="xs" tone={row.experienceType === 'Fresher' ? 'info' : 'accent'}>{row.experienceType}</StatusBadge>}
          </p>
          <p className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }} title={row.email}>{row.applicationNo} · {row.mobile}</p>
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
      key: 'stage',
      label: 'Stage',
      render: (row) => {
        if (!row.flow) return <span style={{ color: 'var(--text-muted)' }}>—</span>;
        const g = flowStage(row.flow.stage);
        return (
          <div className="flex max-w-[260px] flex-col items-start gap-1">
            <StatusBadge tone={g.tone} dot>{g.label}</StatusBadge>
            <span className="whitespace-normal text-[11px]" style={{ color: 'var(--text-muted)' }} title={row.flow.note ?? undefined}>{row.flow.statusText}</span>
          </div>
        );
      },
    },
    {
      key: 'createdAt',
      label: 'Applied',
      render: (row) => {
        const days = daysAgo(row.createdAt);
        return (
          <div className="whitespace-nowrap">
            <p style={{ color: 'var(--text-primary)' }}>{fmtDay(row.createdAt)}</p>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{days === 0 ? 'today' : `${days} day${days === 1 ? '' : 's'} ago`}</p>
          </div>
        );
      },
    },
    {
      key: 'nextAction',
      label: 'Next Action',
      render: (row) => (
        <div className="flex flex-col items-start gap-1">
          <NextActionCell flow={row.flow} />
          {row.nextFollowUp && (
            <span className="whitespace-nowrap text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Follow-up {fmtDay(row.nextFollowUp.dueDate)} · {row.nextFollowUp.type}
            </span>
          )}
        </div>
      ),
    },
  ];

  const renderActions = (row: CandidateRow) => {
    const code = row.currentStatus?.statusCode;
    const closed = row.flow?.closed;
    const done = row.flow?.done;
    const canReopen = closed && (code === 'ON_HOLD' ? can.work : can.overrideStage);
    return (
      <div className="flex items-center gap-1.5">
        <RowAction label="View Candidate 360°" onClick={() => open360(row.id)}><Eye size={15} /></RowAction>
        {can.work && !done && <RowAction label="Edit applicant" onClick={() => setEditing(row)}><Pencil size={15} /></RowAction>}
        {can.work && !done && !closed && <RowAction label="Add follow-up" onClick={() => setFollowUpFor(row)}><CalendarPlus size={15} /></RowAction>}
        {canReopen && (
          <RowAction label={code === 'ON_HOLD' ? 'Resume' : 'Reopen'} onClick={() => void resume(row, code === 'ON_HOLD' ? 'Resume' : 'Reopen')}><RotateCcw size={15} /></RowAction>
        )}
        {can.work && !closed && !done && (
          <>
            <RowAction label="Put on hold" onClick={() => hold(row)}><PauseCircle size={15} /></RowAction>
            <RowAction label="Reject" tone="danger" onClick={() => reject(row)}><XCircle size={15} /></RowAction>
          </>
        )}
        {can.deleteApplicant && !done && (
          <RowAction label="Delete applicant" tone="danger" onClick={() => void remove(row)}><Trash2 size={15} /></RowAction>
        )}
      </div>
    );
  };

  const activeGroup = stage === 'all' ? null : flowStage(stage);
  const filterCount = [filterDept, filterDesig, filterPosting, filterSource, filterExperience].filter(Boolean).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <StatusPillTabs
          items={pillItems}
          value={stage}
          onChange={(v) => { setStage(v); setPage(1); }}
          idPrefix="pipeline-stage"
          size="md"
        />
        {accessLoaded && can.work && (
          <div className="flex shrink-0 gap-2">
            <Button variant="secondary" leftIcon={<Upload size={15} />} onClick={() => setBulkOpen(true)}>Bulk Upload</Button>
            <Button variant="primary" leftIcon={<Plus size={15} />} onClick={() => setAdding(true)}>Add Applicant</Button>
          </div>
        )}
      </div>

      <DataTable
        columns={columns}
        data={records}
        pagination={pagination}
        loading={loading}
        searchValue={search}
        searchPlaceholder="Search application no, name, mobile, email..."
        onSearchChange={(v) => { setSearch(v); setPage(1); }}
        onPageChange={setPage}
        pageSize={pager.pageSize}
        onPageSizeChange={(n) => { pager.setPageSize(n); setPage(1); }}
        onRowClick={(row) => open360(row.id)}
        renderRowActions={renderActions}
        emptyMessage={activeGroup ? `No candidates in the ${activeGroup.label} stage.` : 'No applicants yet. Use Add Applicant to register the first one.'}
        filters={
          <>
            <div className="min-w-[170px]">
              <SearchableSelect value={filterDept} options={deptOptions} onChange={(v) => { setFilterDept(String(v)); setPage(1); }} placeholder="Department" />
            </div>
            <div className="min-w-[170px]">
              <SearchableSelect value={filterDesig} options={desigOptions} onChange={(v) => { setFilterDesig(String(v)); setPage(1); }} placeholder="Designation" />
            </div>
            <div className="min-w-[170px]">
              <SearchableSelect value={filterPosting} options={postingOptions} onChange={(v) => { setFilterPosting(String(v)); setPage(1); }} placeholder="Job Opening" />
            </div>
            <div className="min-w-[140px]">
              <SearchableSelect value={filterSource} options={sourceOptions} onChange={(v) => { setFilterSource(String(v)); setPage(1); }} placeholder="Source" />
            </div>
            <div className="min-w-[150px]">
              <SearchableSelect value={filterExperience} options={[{ label: 'Fresher', value: 'Fresher' }, { label: 'Experienced', value: 'Experienced' }]} onChange={(v) => { setFilterExperience(String(v)); setPage(1); }} placeholder="Experience" />
            </div>
            {filterCount > 0 && (
              <ResetFiltersButton count={filterCount} onClick={() => { setFilterDept(''); setFilterDesig(''); setFilterPosting(''); setFilterSource(''); setFilterExperience(''); setPage(1); }} />
            )}
          </>
        }
      />

      {(adding || editing) && (
        <ApplicantFormDialog
          open
          initial={editing}
          onClose={() => { setAdding(false); setEditing(null); }}
          onSaved={() => { setAdding(false); setEditing(null); void fetchData(); }}
        />
      )}
      {bulkOpen && <BulkUploadDialog open onClose={() => setBulkOpen(false)} onImported={() => void fetchData()} />}
      {followUpFor && (
        <AddFollowUpDialog
          open
          candidate={followUpFor}
          onClose={() => setFollowUpFor(null)}
          onSaved={() => { setFollowUpFor(null); void fetchData(); }}
        />
      )}
    </div>
  );
}
