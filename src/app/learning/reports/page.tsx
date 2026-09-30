'use client';

/**
 * Training Reports (BRD §41) — generic report viewer. Pick a report type,
 * optional date range, then render the columns/rows returned by
 * /api/training-reports and export to CSV.
 */

import { useState } from 'react';
import { Alert, Button, DataTable, PageHeader, SearchableSelect, SectionCard } from '@/components/ui';
import type { Column } from '@/components/ui';
import { exportCsv } from '@/lib/exportCsv';
import { exportXlsx } from '@/lib/exportXlsx';

type Cell = string | number | null;
interface ReportData { type: string; columns: string[]; rows: Cell[][] }

const REPORTS = [
  { value: 'schedule-list', label: 'Schedule List' },
  { value: 'employee-history', label: 'Employee Training History' },
  { value: 'department-wise', label: 'Department-wise Nominations' },
  { value: 'hours', label: 'Training Hours (Monthly)' },
  { value: 'cost', label: 'Training Cost' },
  { value: 'budget', label: 'Budget Utilization' },
  { value: 'effectiveness', label: 'Effectiveness' },
  { value: 'certification', label: 'Certification Register' },
  { value: 'assessment-results', label: 'Assessment Results' },
  { value: 'attendance', label: 'Attendance Register' },
  { value: 'planned-vs-actual', label: 'Planned vs Actual' },
  { value: 'annual', label: 'Annual Training Report' },
  { value: 'monthly', label: 'Monthly Training Report' },
  { value: 'tna', label: 'TNA Report' },
  { value: 'pending', label: 'Pending Training' },
  { value: 'overdue', label: 'Overdue Training' },
  { value: 'upcoming', label: 'Upcoming Training' },
  { value: 'trainer-performance', label: 'Trainer Performance' },
  { value: 'roi', label: 'Training ROI' },
  { value: 'feedback', label: 'Feedback Report' },
];

export default function TrainingReportsPage() {
  const [type, setType] = useState('schedule-list');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [report, setReport] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ type });
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      const res = await fetch(`/api/training-reports?${params}`);
      if (!res.ok) throw new Error((await res.json()).error ?? 'Failed');
      setReport(await res.json());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
      setReport(null);
    } finally {
      setLoading(false);
    }
  };

  interface RowObj { [key: string]: Cell; id: number }
  const tableData: RowObj[] = (report?.rows ?? []).map((r, i) => {
    const o: RowObj = { id: i };
    report?.columns.forEach((c, ci) => { o[c] = r[ci]; });
    return o;
  });
  const cols: Column<RowObj>[] = (report?.columns ?? []).map((c) => ({
    key: c, label: c, render: (row) => String(row[c] ?? '—'),
  }));

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Learning"
        title="Training Reports"
        description="Pick a report type and an optional date range, then export the result."
      />

      <SectionCard title="Filters">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex w-72 flex-col gap-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Report</label>
            <SearchableSelect
              value={type}
              options={REPORTS.map((r) => ({ value: r.value, label: r.label }))}
              onChange={(v) => { if (v !== '') setType(String(v)); }}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>From</label>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="form-control" />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>To</label>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="form-control" />
          </div>
          <Button variant="primary" onClick={run} loading={loading}>
            {loading ? 'Running…' : 'Run Report'}
          </Button>
          {report && (
            <>
              <Button
                onClick={() => exportCsv(`${type}.csv`, tableData.map((row) => Object.fromEntries(Object.entries(row).filter(([k]) => k !== 'id'))))}
              >
                Export CSV
              </Button>
              <Button
                onClick={() => exportXlsx(`${type}.xlsx`, tableData.map((row) => Object.fromEntries(Object.entries(row).filter(([k]) => k !== 'id'))), String(type))}
              >
                Export Excel
              </Button>
              <Button
                onClick={() => window.print()}
                title="Print or save as PDF via the browser print dialog"
              >
                Print / PDF
              </Button>
            </>
          )}
        </div>
      </SectionCard>

      {error && <Alert tone="danger">{error}</Alert>}

      {report && (
        <SectionCard title={REPORTS.find((r) => r.value === type)?.label} count={report.rows.length} flush>
          <DataTable variant="card" clientPaging columns={cols} data={tableData} loading={loading} emptyMessage="No rows for this report." />
        </SectionCard>
      )}
    </div>
  );
}
