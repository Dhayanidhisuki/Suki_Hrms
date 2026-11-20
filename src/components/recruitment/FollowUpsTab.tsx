/**
 * Follow-ups — one place for what HR promised to come back to: overdue first,
 * then today, then upcoming. Optional, and never holds up a stage.
 */

'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CalendarClock, CheckCircle2, Plus, XCircle } from 'lucide-react';
import { Button, DataTable, ModuleKpiRow, RowAction, StatusBadge, StatusPillTabs, useConfirm, useToast, type Column, type StatusPillItem } from '@/components/ui';
import { AddFollowUpDialog } from './FollowUpDialog';
import { useRecruitmentAccess } from './useRecruitmentAccess';
import { usePageSize } from '@/hooks/usePageSize';

interface FollowUpRow {
  id: number;
  dueDate: string;
  dueTime: string | null;
  type: string;
  notes: string | null;
  status: string;
  outcome: string | null;
  candidate: { id: number; applicationNo: string; firstName: string; lastName: string; mobile: string; currentStatus?: { statusName: string } | null };
  assignedTo: { id: number; firstName: string; lastName: string } | null;
}

type Bucket = 'overdue' | 'today' | 'upcoming' | 'done';
interface Counts { overdue: number; today: number; upcoming: number; done: number }

const fmtDue = (d: string) => new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });

export default function FollowUpsTab() {
  const router = useRouter();
  const toast = useToast();
  const { prompt, confirm } = useConfirm();
  const { can } = useRecruitmentAccess();
  const [bucket, setBucket] = useState<Bucket>('today');
  const [rows, setRows] = useState<FollowUpRow[]>([]);
  const [counts, setCounts] = useState<Counts>({ overdue: 0, today: 0, upcoming: 0, done: 0 });
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const pager = usePageSize(20, 'follow-ups');
  const [pagination, setPagination] = useState({ page: 1, limit: pager.limit, total: 0, totalPages: 0 });
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ bucket, page: String(page), limit: String(pager.limit) });
      if (search) params.set('search', search);
      const res = await fetch(`/api/recruitment/follow-ups?${params}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Could not load follow-ups');
      setRows(json.data ?? []);
      setPagination(json.pagination);
      setCounts(json.counts);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not load follow-ups');
    } finally {
      setLoading(false);
    }
  }, [bucket, page, pager.limit, search, toast]);

  useEffect(() => { void load(); }, [load]);

  const patch = async (id: number, body: Record<string, unknown>, done: string) => {
    const res = await fetch(`/api/recruitment/follow-ups/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) { toast.error(json.error ?? 'Could not update'); return; }
    toast.success(done);
    void load();
  };

  const markDone = async (row: FollowUpRow) => {
    const outcome = await prompt({
      title: 'Mark this follow-up done?',
      message: `${row.candidate.firstName} ${row.candidate.lastName} · ${row.type}`,
      placeholder: 'What happened? (optional)',
      confirmLabel: 'Mark Done',
      multiline: true,
    });
    if (outcome === null) return;
    await patch(row.id, { status: 'Done', outcome: outcome.trim() || null }, 'Follow-up done');
  };

  const cancel = async (row: FollowUpRow) => {
    if (!(await confirm({ title: 'Cancel this follow-up?', message: `${row.candidate.firstName} ${row.candidate.lastName} · ${row.type}`, confirmLabel: 'Cancel Follow-up', tone: 'danger' }))) return;
    await patch(row.id, { status: 'Cancelled' }, 'Follow-up cancelled');
  };

  const columns: Column<FollowUpRow>[] = [
    {
      key: 'dueDate',
      label: 'Due',
      render: (r) => (
        <div className="whitespace-nowrap">
          <p className="font-medium" style={{ color: bucket === 'overdue' ? 'var(--color-danger)' : 'var(--text-primary)' }}>{fmtDue(r.dueDate)}</p>
          {r.dueTime && <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{r.dueTime}</p>}
        </div>
      ),
    },
    {
      key: 'candidate',
      label: 'Candidate',
      render: (r) => (
        <div className="min-w-0">
          <Link href={`/recruitment/applicants?tab=candidate-360&candidateId=${r.candidate.id}`} onClick={(e) => e.stopPropagation()} className="font-medium hover:underline" style={{ color: 'var(--text-primary)' }}>
            {r.candidate.firstName} {r.candidate.lastName}
          </Link>
          <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{r.candidate.applicationNo} · {r.candidate.mobile}</p>
        </div>
      ),
    },
    { key: 'type', label: 'Type', render: (r) => <StatusBadge tone="info">{r.type}</StatusBadge> },
    {
      key: 'notes',
      label: 'Notes',
      render: (r) => (
        <div className="max-w-md whitespace-normal">
          <p style={{ color: 'var(--text-primary)' }}>{r.notes ?? '—'}</p>
          {r.outcome && <p className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>Outcome: {r.outcome}</p>}
        </div>
      ),
    },
    { key: 'assignedTo', label: 'Assigned To', render: (r) => (r.assignedTo ? `${r.assignedTo.firstName} ${r.assignedTo.lastName}` : 'Anyone in HR') },
    {
      key: 'stage',
      label: bucket === 'done' ? 'Result' : 'Stage',
      render: (r) => (bucket === 'done'
        ? <StatusBadge tone={r.status === 'Done' ? 'success' : 'neutral'} dot>{r.status}</StatusBadge>
        : <span style={{ color: 'var(--text-muted)' }}>{r.candidate.currentStatus?.statusName ?? '—'}</span>),
    },
  ];

  const pills: StatusPillItem<Bucket>[] = [
    { value: 'overdue', label: 'Overdue', count: counts.overdue, tone: 'danger' },
    { value: 'today', label: 'Today', count: counts.today, tone: 'warning' },
    { value: 'upcoming', label: 'Upcoming', count: counts.upcoming, tone: 'default' },
    { value: 'done', label: 'Done', count: counts.done, tone: 'success' },
  ];

  return (
    <div className="space-y-4">
      <ModuleKpiRow
        columns={4}
        items={[
          { id: 'overdue', label: 'Overdue', value: counts.overdue, subtext: 'Past the due date', icon: CalendarClock, badge: { label: 'Act now', type: counts.overdue > 0 ? 'danger' : 'neutral' } },
          { id: 'today', label: 'Due Today', value: counts.today, subtext: 'To do today', icon: CalendarClock, badge: { label: 'Today', type: 'warning' } },
          { id: 'upcoming', label: 'Upcoming', value: counts.upcoming, subtext: 'Later dates', icon: CalendarClock, badge: { label: 'Planned', type: 'info' } },
          { id: 'done', label: 'Closed', value: counts.done, subtext: 'Done or cancelled', icon: CheckCircle2, badge: { label: 'Closed', type: 'success' } },
        ]}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <StatusPillTabs items={pills} value={bucket} onChange={(v) => { setBucket(v); setPage(1); }} idPrefix="follow-up-bucket" size="md" />
        {can.work && <Button variant="primary" leftIcon={<Plus size={15} />} onClick={() => setAdding(true)}>Add Follow-up</Button>}
      </div>

      <DataTable
        columns={columns}
        data={rows}
        pagination={pagination}
        loading={loading}
        searchValue={search}
        searchPlaceholder="Search name, application no, mobile..."
        onSearchChange={(v) => { setSearch(v); setPage(1); }}
        onPageChange={setPage}
        pageSize={pager.pageSize}
        onPageSizeChange={(n) => { pager.setPageSize(n); setPage(1); }}
        onRowClick={(r) => router.push(`/recruitment/applicants?tab=candidate-360&candidateId=${r.candidate.id}`)}
        emptyMessage={bucket === 'overdue' ? 'Nothing overdue.' : bucket === 'today' ? 'Nothing due today.' : bucket === 'upcoming' ? 'No upcoming follow-ups.' : 'No closed follow-ups yet.'}
        renderRowActions={can.work && bucket !== 'done' ? (r) => (
          <div className="flex items-center gap-1.5">
            <RowAction label="Mark done" onClick={() => void markDone(r)}><CheckCircle2 size={15} /></RowAction>
            <RowAction label="Cancel follow-up" tone="danger" onClick={() => void cancel(r)}><XCircle size={15} /></RowAction>
          </div>
        ) : undefined}
      />

      {adding && <AddFollowUpDialog open onClose={() => setAdding(false)} onSaved={() => { setAdding(false); void load(); }} />}
    </div>
  );
}
