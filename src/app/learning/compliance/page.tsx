'use client';

/**
 * Mandatory Training Compliance (BRD §39/§42) — per-employee status for all
 * MANDATORY nominations: compliant / overdue / pending / not started.
 */

import { useState, useEffect, useMemo } from 'react';
import { Alert, Button, DataTable, KPICard, KPIGrid, PageHeader, PreviewButton, StatusBadge, StatusFilterTabs } from '@/components/ui';
import type { BadgeTone, Column } from '@/components/ui';
import { exportCsv } from '@/lib/exportCsv';
import { exportXlsx, xlsxBlob } from '@/lib/exportXlsx';
import { printTable } from '@/lib/printTable';
import { EMP_ID_LABEL, empId } from '@/lib/employeeId';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, monthKey, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';

interface Row {
  id: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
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

// Compliance is derived server-side per mandatory nomination; the whole list is
// fetched once and the tabs filter it here.
const COMPLIANCE_STATUSES = ['NOT_STARTED', 'PENDING', 'OVERDUE', 'COMPLIANT', 'NOT_COMPLETED', 'EXEMPTED'];
const COMPLIANCE_TONES = { not_started: 'default', compliant: 'success', overdue: 'danger', not_completed: 'danger', pending: 'warning', exempted: 'neutral' } as const;
const getCompliance = (r: Row) => r.compliance;

export default function CompliancePage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [kpis, setKpis] = useState({ total: 0, compliant: 0, overdue: 0, notStarted: 0, pending: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const tabs = useStatusTabs(rows, getCompliance, { statuses: COMPLIANCE_STATUSES, tones: COMPLIANCE_TONES });
  const dir = useEmployeeDirectory();
  // Department / designation come on the row; employee type only via the directory.
  const filterDefs = useMemo<FilterDef<Row>[]>(
    () => [
      { key: 'month', label: 'Months', get: (r) => monthKey(r.scheduledDate), format: formatMonthKey, sort: 'desc' },
      { key: 'department', label: 'Departments', get: (r) => r.departmentName, width: 'w-48' },
      { key: 'designation', label: 'Designations', get: (r) => r.designationName, width: 'w-48' },
      ...(dir.byCode.size > 0
        ? [{ key: 'employeeType', label: 'Employee Types', get: (r: Row) => dir.byCode.get(r.employeeCode)?.employeeType ?? '', width: 'w-48' } as FilterDef<Row>]
        : []),
      { key: 'program', label: 'Trainings', get: (r) => r.program, width: 'w-52' },
    ],
    [dir],
  );
  const f = useTableFilters(tabs.filtered, filterDefs);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      try {
        const res = await fetch('/api/training-compliance');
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
  }, []);

  const columns: Column<Row>[] = [
    { key: 'employeeCode', label: EMP_ID_LABEL, render: (r) => empId(r) },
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

  const exportRows = () => rows.map((r) => ({
    [EMP_ID_LABEL]: empId(r), Employee: r.employeeName, Department: r.departmentName, Role: r.designationName,
    Training: r.program, Scheduled: r.scheduledDate, Nomination: r.nominationStatus, Compliance: r.compliance,
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Learning"
        title="Mandatory Training Compliance"
        description="Per-employee compliance status for all mandatory training nominations."
        actions={
          <>
            <PreviewButton
              source={async () => xlsxBlob(exportRows(), 'Compliance')} disabled={!rows.length}
              title="Mandatory Training Compliance"
              fileName="training-compliance.xlsx"
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => exportCsv('training-compliance.csv', exportRows())}
            >
              Export CSV
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => exportXlsx('training-compliance.xlsx', exportRows(), 'Compliance')}
            >
              Export Excel
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => printTable('Mandatory Training Compliance', [
                { label: EMP_ID_LABEL, value: (r: Row) => empId(r) },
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

      <StatusFilterTabs tabs={tabs} />
      <DataTable
        variant="card"
        columns={columns}
        data={f.filtered}
        loading={loading}
        filters={f.controls}
        emptyMessage={tabs.value ? `No ${tabs.value.replace(/_/g, ' ')} mandatory training assignments.` : 'No mandatory training assignments.'}
      />
    </div>
  );
}
