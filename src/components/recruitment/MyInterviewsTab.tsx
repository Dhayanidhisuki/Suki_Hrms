/**
 * My Interviews tab — the signed-in interviewer's own queue (BRD §4.10, §10).
 * The API returns only interviews assigned to the employee linked to the
 * logged-in user, so an interviewer sees just their assigned candidates.
 */

'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { DataTable, StatusFilterTabs, useToast, type Column } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';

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
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 0 });

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ mine: '1', page: String(page), limit: '20' });
      if (statusFilter) params.set('status', statusFilter);
      const res = await fetch(`/api/recruitment/interview-schedules?${params}`);
      const json = await res.json();
      setNotLinked(Boolean(json.notLinked));
      setRecords(json.data ?? []);
      setPagination(json.pagination ?? { page: 1, limit: 20, total: 0, totalPages: 0 });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to fetch');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, page, toast]);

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
        const colors: Record<string, string> = { Completed: '#dcfce7', Scheduled: '#dbeafe', Pending: '#fef3c7', Cancelled: '#fee2e2' };
        const textColors: Record<string, string> = { Completed: '#166534', Scheduled: '#1e40af', Pending: '#92400e', Cancelled: '#991b1b' };
        return <span className="px-2 py-0.5 text-xs font-medium rounded-full" style={{ backgroundColor: colors[row.status] ?? '#f3f4f6', color: textColors[row.status] ?? '#6b7280' }}>{row.status}</span>;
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
