/**
 * Every candidate on one list. Clicking a row opens them on the current page
 * (Candidate 360°, Documents, Final Selection, Joining, Joining Forms).
 */

'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { DataTable, StatusBadge, useToast, type Column } from '@/components/ui';
import { flowStage, type CandidateFlow } from '@/lib/recruitment/flow';
import { usePageSize } from '@/hooks/usePageSize';

interface CandidateRow {
  id: number;
  applicationNo: string;
  fullName: string;
  mobile: string;
  experienceType: string | null;
  department?: { name: string } | null;
  designation?: { name: string } | null;
  flow: CandidateFlow | null;
}

export default function CandidatePicker({ onOpen, actionLabel = 'View 360°' }: { onOpen: (id: number) => void; actionLabel?: string }) {
  const toast = useToast();
  const [rows, setRows] = useState<CandidateRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const pager = usePageSize(20, 'candidate-picker');
  const [pagination, setPagination] = useState({ page: 1, limit: pager.limit, total: 0, totalPages: 0 });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ flow: '1', page: String(page), limit: String(pager.limit) });
      if (search) params.set('search', search);
      const res = await fetch(`/api/recruitment/candidates?${params}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Could not load candidates');
      setRows(json.data ?? []);
      setPagination(json.pagination ?? { page: 1, limit: pager.limit, total: 0, totalPages: 0 });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not load candidates');
    } finally {
      setLoading(false);
    }
  }, [page, pager.limit, search, toast]);

  useEffect(() => { void load(); }, [load]);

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
          <p className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>{row.applicationNo} · {row.mobile}</p>
        </div>
      ),
    },
    {
      key: 'designation',
      label: 'Position',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate" style={{ color: 'var(--text-primary)' }}>{row.designation?.name ?? '—'}</p>
          <p className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>{row.department?.name ?? '—'}</p>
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
          <div className="flex max-w-[280px] flex-col items-start gap-1">
            <StatusBadge tone={g.tone} dot>{g.label}</StatusBadge>
            <span className="whitespace-normal text-[11px]" style={{ color: 'var(--text-muted)' }}>{row.flow.statusText}</span>
          </div>
        );
      },
    },
    {
      key: 'open',
      label: '',
      render: () => (
        <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium" style={{ color: 'var(--primary)' }}>
          {actionLabel} <ArrowRight size={13} />
        </span>
      ),
    },
  ];

  return (
    <DataTable
      columns={columns}
      data={rows}
      pagination={pagination}
      loading={loading}
      searchValue={search}
      searchPlaceholder="Search application no, name, mobile, email..."
      onSearchChange={(v) => { setSearch(v); setPage(1); }}
      onPageChange={setPage}
      pageSize={pager.pageSize}
      onPageSizeChange={(n) => { pager.setPageSize(n); setPage(1); }}
      onRowClick={(row) => onOpen(row.id)}
      emptyMessage={search ? 'No candidates match your search.' : 'No candidates yet.'}
    />
  );
}
