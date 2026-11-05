/**
 * Employee Self Service — Payslip Download. Self-service: always the
 * logged-in user's own payroll lines, resolved server-side. Only published
 * (APPROVED/LOCKED) months are listed — a payslip still being processed by
 * HR is not shown. Read-only: reuses PayslipView, the same rendering the
 * HR payslip page uses, with no ad-hoc editing controls.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { PayslipView, fmt, type PayrollLineDetail } from '@/components/payroll/PayslipView';
import { Button, DataTable, PageHeader, PreviewButton, StatusBadge, useToast, type Column } from '@/components/ui';
import { downloadUrl } from '@/lib/downloadUrl';
import { useTableFilters, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';

interface PayslipListRow {
  id: number;
  netSalary: string | null;
  status: string;
  payrollStatus: 'PUBLISHED' | 'PROCESSING';
  processedOn: string | null;
  payslipAvailable: boolean;
  payrollRun: { id: number; year: number; month: number; status: string };
}

function monthLabel(year: number, month: number) {
  return `${new Date(2000, month - 1, 1).toLocaleString('default', { month: 'long' })} ${year}`;
}

const PAYSLIP_FILTER_DEFS: FilterDef<PayslipListRow>[] = [
  { key: 'year', label: 'Years', get: (r) => r.payrollRun.year, sort: 'desc', width: 'w-36' },
  { key: 'month', label: 'Months', get: (r) => `${r.payrollRun.year}-${String(r.payrollRun.month).padStart(2, '0')}`, format: formatMonthKey, sort: 'desc' },
];

export default function EssPayslipPage() {
  const [list, setList] = useState<PayslipListRow[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [line, setLine] = useState<PayrollLineDetail | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingLine, setLoadingLine] = useState(false);
  const toast = useToast();

  const fetchList = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await fetch('/api/workforce/my-payslips');
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Failed to load payslips');
      }
      const json = await res.json();
      setList(json.data ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load payslips');
    } finally {
      setLoadingList(false);
    }
  }, [toast]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchList();
  }, [fetchList]);

  const fetchLine = useCallback(async (id: number) => {
    setLoadingLine(true);
    try {
      const res = await fetch(`/api/workforce/my-payslips/${id}`);
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Failed to load payslip');
      }
      setLine(await res.json());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load payslip');
    } finally {
      setLoadingLine(false);
    }
  }, [toast]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (selectedId) void fetchLine(selectedId);
  }, [selectedId, fetchLine]);

  const f = useTableFilters(list, PAYSLIP_FILTER_DEFS);

  if (selectedId && line) {
    return (
      <div className="space-y-4">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setSelectedId(null)}
          className="print:hidden"
          style={{ color: 'var(--primary)' }}
        >
          ← Back to Payslips
        </Button>
        <PayslipView line={line} />
      </div>
    );
  }

  const columns: Column<PayslipListRow>[] = [
    {
      key: 'month',
      label: 'Month',
      render: (row) => monthLabel(row.payrollRun.year, row.payrollRun.month),
      className: 'font-medium',
    },
    {
      key: 'status',
      label: 'Status',
      render: (row) =>
        row.payrollStatus === 'PUBLISHED' ? (
          <StatusBadge tone="success">Published</StatusBadge>
        ) : (
          <StatusBadge tone="warning">Processing</StatusBadge>
        ),
    },
    {
      key: 'netSalary',
      label: 'Net Salary',
      numeric: true,
      render: (row) => (row.payslipAvailable ? `₹${fmt(row.netSalary ?? '0')}` : '—'),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Self Service"
        title="My Payslips"
        description="View and download your published payslips."
      />

      <div className="flex flex-wrap items-center gap-2">{f.controls}</div>

      <DataTable
        variant="card"
        columns={columns}
        data={f.filtered}
        loading={loadingList || loadingLine}
        emptyMessage="No payroll has been run for you yet."
        renderRowActions={(row) =>
          row.payslipAvailable ? (
            <span className="inline-flex gap-2">
              <Button size="xs" variant="secondary" onClick={() => setSelectedId(row.id)}>
                View
              </Button>
              <PreviewButton
                size="xs"
                source={`/api/workforce/my-payslips/${row.id}/pdf`}
                title={`Payslip — ${monthLabel(row.payrollRun.year, row.payrollRun.month)}`}
                fileName={`payslip-${row.payrollRun.year}-${String(row.payrollRun.month).padStart(2, '0')}.pdf`}
              />
              <Button
                size="xs"
                variant="secondary"
                onClick={() => downloadUrl(`/api/workforce/my-payslips/${row.id}/pdf`)}
                title="Download payslip PDF (FORM-25B format)"
                style={{ color: 'var(--primary)', borderColor: 'var(--primary)' }}
              >
                Download PDF
              </Button>
            </span>
          ) : (
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Payroll in progress</span>
          )
        }
      />
    </div>
  );
}
