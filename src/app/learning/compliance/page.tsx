'use client';

/**
 * Mandatory Training Compliance (BRD §39/§42) — per-employee status for all
 * MANDATORY nominations: compliant / overdue / pending / not started.
 */

import { useState, useEffect } from 'react';
import { Alert, Button, DataTable, KPICard, KPIGrid, PageHeader, SearchableSelect, StatusBadge } from '@/components/ui';
import type { BadgeTone, Column } from '@/components/ui';
import { exportCsv } from '@/lib/exportCsv';
import { exportXlsx } from '@/lib/exportXlsx';
import { printTable } from '@/lib/printTable';

interface Row {
  id: number;
  employeeCode: string;
  employeeName: string;
  departmentName: string;
  designationName: string;
  program: string;
  scheduledDate: string;
  nominationStatus: string;
  compliance: string;
}

const STATUS_TONE: Record<string, BadgeTone> = {
  COMPLIANT: 'success',
  OVERDUE: 'danger',
  PENDING: 'warning',
  NOT_STARTED: 'info',
  NOT_COMPLETED: 'danger',
  EXEMPTED: 'neutral',
};

export default function CompliancePage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [kpis, setKpis] = useState({ total: 0, compliant: 0, overdue: 0, notStarted: 0, pending: 0 });
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/training-compliance${status ? `?status=${status}` : ''}`);
        if (!res.ok) throw new Error('Failed to load');
        const json = await res.json();
        if (!mounted) return;
        setRows(json.data);
        setKpis(json.kpis);
      } catch (err) {
        if (mounted) setError(err instanceof Error ? err.message : 'Failed');
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void load();
    return () => { mounted = false; };
  }, [status]);

  const columns: Column<Row>[] = [
    { key: 'employeeCode', label: 'Code' },
    { key: 'employeeName', label: 'Employee', sortable: true },
    { key: 'departmentName', label: 'Department' },
    { key: 'designationName', label: 'Role' },
    { key: 'program', label: 'Mandatory Training' },
    { key: 'scheduledDate', label: 'Scheduled' },
    { key: 'nominationStatus', label: 'Nomination' },
    {
      key: 'compliance', label: 'Compliance',
      render: (r) => <StatusBadge tone={STATUS_TONE[r.compliance] ?? 'warning'}>{r.compliance.replace('_', ' ')}</StatusBadge>,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Learning"
        title="Mandatory Training Compliance"
        description="Per-employee compliance status for all mandatory training nominations."
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => exportCsv('training-compliance.csv', rows.map((r) => ({
                Code: r.employeeCode, Employee: r.employeeName, Department: r.departmentName, Role: r.designationName,
                Training: r.program, Scheduled: r.scheduledDate, Nomination: r.nominationStatus, Compliance: r.compliance,
              })))}
            >
              Export CSV
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => exportXlsx('training-compliance.xlsx', rows.map((r) => ({
                Code: r.employeeCode, Employee: r.employeeName, Department: r.departmentName, Role: r.designationName,
                Training: r.program, Scheduled: r.scheduledDate, Nomination: r.nominationStatus, Compliance: r.compliance,
              })), 'Compliance')}
            >
              Export Excel
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => printTable('Mandatory Training Compliance', [
                { label: 'Code', value: (r: { employeeCode: string }) => r.employeeCode },
                { label: 'Employee', value: (r: { employeeName: string }) => r.employeeName },
                { label: 'Department', value: (r: { departmentName: string | null }) => r.departmentName },
                { label: 'Role', value: (r: { designationName: string | null }) => r.designationName },
                { label: 'Training', value: (r: { program: string }) => r.program },
                { label: 'Scheduled', value: (r: { scheduledDate: string | null }) => r.scheduledDate },
                { label: 'Nomination', value: (r: { nominationStatus: string }) => r.nominationStatus },
                { label: 'Compliance', value: (r: { compliance: string }) => r.compliance },
              ], rows)}
              title="Print or save as PDF via the browser print dialog"
            >
              Print / PDF
            </Button>
          </>
        }
      />

      <KPIGrid columns={4}>
        <KPICard label="Mandatory Items" value={kpis.total} tone="info" />
        <KPICard label="Compliant" value={kpis.compliant} tone="success" />
        <KPICard label="Overdue" value={kpis.overdue} tone="danger" />
        <KPICard label="Pending / Not Started" value={kpis.pending + kpis.notStarted} tone="warning" />
      </KPIGrid>

      {error && <Alert tone="danger">{error}</Alert>}

      <DataTable
        variant="card"
        columns={columns}
        data={rows}
        loading={loading}
        emptyMessage="No mandatory training assignments."
        filters={
          <div className="w-48">
            <SearchableSelect
              value={status}
              options={Object.keys(STATUS_TONE).map((s) => ({ value: s, label: s.replace('_', ' ') }))}
              onChange={(v) => setStatus(String(v))}
              placeholder="All Statuses"
            />
          </div>
        }
      />
    </div>
  );
}
