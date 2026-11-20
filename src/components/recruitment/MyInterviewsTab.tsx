/**
 * My Interviews tab — the signed-in interviewer's own queue (BRD §4.10, §10).
 * The API returns only interviews assigned to the employee linked to the
 * logged-in user, so an interviewer sees just their assigned candidates.
 */

'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { DataTable, StatusBadge, StatusFilterTabs, statusTone, useToast, type Column } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { usePageSize } from '@/hooks/usePageSize';

interface ScheduleRow {
  id: number;
  scheduledDate: string;
  startTime: string;
  mode: string;
  locationOrLink: string | null;
  status: string;
  candidate: { id: number; applicationNo: string; firstName: string; lastName: string; mobile: string; email: string; };
  interviewLevel: { id: number; levelName: string; };
  interviewType: { id: number; typeName: string; };
  evaluationSummary: { result: string; weightedScore: number } | null;
}

const STATUS_FILTERS = ['Pending', 'Scheduled', 'Completed', 'Cancelled'];
const STATUS_TONES = { Pending: 'warning', Scheduled: 'default', Completed: 'success', Cancelled: 'danger' } as const;
const getScheduleStatus = (r: ScheduleRow) => r.status;

const defaultEvaluateHref = (id: number) => `/recruitment/interviews?tab=evaluation&scheduleId=${id}`;

/** `evaluateHref` lets the ESS page (/ess/my-interviews) keep the interviewer inside their own screen. */
export default function MyInterviewsTab({ evaluateHref = defaultEvaluateHref }: { evaluateHref?: (scheduleId: number) => string } = {}) {
  const router = useRouter();
  const toast = useToast();
  const [records, setRecords] = useState<ScheduleRow[]>([]);
  const [notLinked, setNotLinked] = useState(false);
  // Server-paged + server-filtered (`status` param), so the pills carry no counts.
  const tabs = useStatusTabs(records, getScheduleStatus, { statuses: STATUS_FILTERS, tones: STATUS_TONES, includeUnknown: false, hideCounts: true });
  // The hook lower-cases its value; the API matches the stored casing.
  const statusFilter = STATUS_FILTERS.find((s) => s.toLowerCase() === tabs.value) ?? '';
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  const pager = usePageSize(20, 'my-interviews');
  const [pagination, setPagination] = useState({ page: 1, limit: pager.limit, total: 0, totalPages: 0 });

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ mine: '1', page: String(page), limit: String(pager.limit) });
      if (statusFilter) params.set('status', statusFilter);
      const res = await fetch(`/api/recruitment/interview-schedules?${params}`);
      const json = await res.json();
      setNotLinked(Boolean(json.notLinked));
      setRecords(json.data ?? []);
      setPagination(json.pagination ?? { page: 1, limit: pager.limit, total: 0, totalPages: 0 });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to fetch');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, page, pager.limit, toast]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const columns: Column<ScheduleRow>[] = [
    { key: 'candidate', label: 'Candidate', render: (row) => `${row.candidate?.firstName} ${row.candidate?.lastName}` },
    { key: 'interviewLevel', label: 'Level', render: (row) => row.interviewLevel?.levelName ?? '—' },
    { key: 'interviewType', label: 'Type', render: (row) => row.interviewType?.typeName ?? '—' },
    { key: 'scheduledDate', label: 'Date', render: (row) => new Date(row.scheduledDate).toLocaleDateString() },
    { key: 'startTime', label: 'Time', render: (row) => row.startTime },
    { key: 'mode', label: 'Mode' },
    {
      key: 'status', label: 'Status',
      render: (row) => {
        return <StatusBadge tone={statusTone(row.status)} dot>{row.status}</StatusBadge>;
      },
    },
    {
      key: 'result', label: 'Result',
      render: (row) => row.evaluationSummary ? `${row.evaluationSummary.result} (${Number(row.evaluationSummary.weightedScore).toFixed(1)}%)` : '—',
    },
  ];

  if (notLinked) {
    return (
      <div className="card p-8 text-center">
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
          Your login is not linked to an employee record, so there is no interview queue to show. Ask HR to link your login to your employee profile.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <StatusFilterTabs tabs={{ ...tabs, setValue: (v) => { tabs.setValue(v); setPage(1); } }} className="mb-0" />
      <DataTable
        columns={columns}
        data={records}
        pagination={pagination}
        loading={loading}
        onPageChange={setPage}
        pageSize={pager.pageSize}
        onPageSizeChange={(n) => { pager.setPageSize(n); setPage(1); }}
        emptyMessage={statusFilter ? `No ${statusFilter} interviews.` : 'No interviews are assigned to you.'}
        renderRowActions={(row) => (
          row.status === 'Scheduled' ? (
            <button
              onClick={() => router.push(evaluateHref(row.id))}
              className="text-xs font-medium hover:underline"
              style={{ color: 'var(--primary)' }}
            >
              Evaluate
            </button>
          ) : row.status === 'Completed' ? (
            <button
              onClick={() => router.push(evaluateHref(row.id))}
              className="text-xs font-medium hover:underline"
              style={{ color: 'var(--primary)' }}
            >
              View
            </button>
          ) : null
        )}
      />
    </div>
  );
}
