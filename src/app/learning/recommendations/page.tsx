'use client';

/**
 * Training Recommendations (BRD §32–33) — for every open competency/skill
 * gap, lists the active programs that address it (matched via
 * program.competencyId / program.skillId), ranked by gap size.
 */

import { useState, useEffect, useMemo } from 'react';
import { Alert, Button, DataTable, KPICard, KPIGrid, PageHeader, PreviewButton, StatusBadge } from '@/components/ui';
import type { BadgeTone, Column } from '@/components/ui';
import { exportCsv } from '@/lib/exportCsv';
import { exportXlsx, xlsxBlob } from '@/lib/exportXlsx';
import { printTable } from '@/lib/printTable';
import { EMP_ID_LABEL, empId } from '@/lib/employeeId';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { employeeOrgFilters } from '@/hooks/employeeOrgFilters';

interface Rec {
  id: number;
  employeeId: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  employeeName: string;
  itemType: 'COMPETENCY' | 'SKILL' | 'CERT_EXPIRY' | 'RETRAINING' | 'MANDATORY';
  source?: 'GAP' | 'CERT_EXPIRY' | 'RETRAINING' | 'MANDATORY';
  itemId: number;
  itemName: string;
  requiredLevel: number;
  currentLevel: number;
  gap: number;
  programs: { id: number; name: string; method: string | null; duration: number | null; estimatedCost: number | null }[];
}

export default function RecommendationsPage() {
  const [rows, setRows] = useState<Rec[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [employeeId, setEmployeeId] = useState('');
  const dir = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<Rec>[]>(
    () => [
      { key: 'source', label: 'Sources', get: (r) => (r.source ?? r.itemType).replace(/_/g, ' ') },
      ...employeeOrgFilters<Rec>(dir, (r) => dir.byId.get(r.employeeId)),
    ],
    [dir],
  );
  const f = useTableFilters(rows, filterDefs);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/training-recommendations${employeeId ? `?employeeId=${employeeId}` : ''}`);
        if (!res.ok) throw new Error('Failed to load');
        const json = await res.json();
        if (mounted) setRows((json.data as Omit<Rec, 'id'>[]).map((r, i) => ({ ...r, id: i + 1 })));
      } catch (err) {
        if (mounted) setError(err instanceof Error ? err.message : 'Failed');
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void load();
    return () => { mounted = false; };
  }, [employeeId]);

  const columns: Column<Rec>[] = [
    { key: 'employeeCode', label: EMP_ID_LABEL, render: (r) => empId(r) },
    { key: 'employeeName', label: 'Employee', sortable: true },
    {
      key: 'itemType', label: 'Type', render: (r) => {
        const src = r.source ?? r.itemType;
        const tone: Record<string, BadgeTone> = {
          GAP: 'accent',
          SKILL: 'info',
          COMPETENCY: 'accent',
          CERT_EXPIRY: 'warning',
          RETRAINING: 'warning',
          MANDATORY: 'danger',
        };
        return <StatusBadge tone={tone[src] ?? 'accent'}>{src.replace(/_/g, ' ')}</StatusBadge>;
      },
    },
    { key: 'itemName', label: 'Gap Item' },
    { key: 'gap', label: 'Gap', render: (r) => `${r.currentLevel} → ${r.requiredLevel} (−${r.gap})` },
    {
      key: 'programs', label: 'Recommended Programs',
      render: (r) => r.programs.length
        ? r.programs.map((p) => `${p.name}${p.method ? ` (${p.method})` : ''}`).join(', ')
        : <span className="text-xs" style={{ color: 'var(--color-danger)' }}>No matching program — create one</span>,
    },
  ];

  const unmatched = rows.filter((r) => r.programs.length === 0).length;

  const exportRows = () => rows.map((r) => ({ [EMP_ID_LABEL]: empId(r), Employee: r.employeeName, Type: r.itemType, Item: r.itemName, Current: r.currentLevel, Required: r.requiredLevel, Gap: r.gap, Programs: r.programs.map((p) => p.name).join('; ') }));

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Learning"
        title="Training Recommendations"
        description="Open competency and skill gaps matched to the programs that address them."
        actions={
          <>
            <input value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} placeholder="Employee ID" type="number" className="form-control w-32" />
            <PreviewButton
              source={async () => xlsxBlob(exportRows(), 'Recommendations')} disabled={!rows.length}
              title="Training Recommendations"
              fileName="training-recommendations.xlsx"
              size="md"
            />
            <Button
              onClick={() => exportCsv('training-recommendations.csv', exportRows())}
            >
              Export CSV
            </Button>
            <Button
              onClick={() => exportXlsx('training-recommendations.xlsx', exportRows(), 'Recommendations')}
            >
              Export Excel
            </Button>
            <Button
              onClick={() => printTable('Training Recommendations', [
                { label: EMP_ID_LABEL, value: (r: Rec) => empId(r) },
                { label: 'Employee', value: (r: { employeeName: string }) => r.employeeName },
                { label: 'Type', value: (r: { itemType: string }) => r.itemType },
                { label: 'Item', value: (r: { itemName: string }) => r.itemName },
                { label: 'Current', value: (r: { currentLevel: number }) => r.currentLevel },
                { label: 'Required', value: (r: { requiredLevel: number }) => r.requiredLevel },
                { label: 'Gap', value: (r: { gap: number }) => r.gap },
                { label: 'Programs', value: (r: { programs: { name: string }[] }) => r.programs.map((p) => p.name).join('; ') },
              ], rows)}
              title="Print or save as PDF via the browser print dialog"
            >
              Print / PDF
            </Button>
          </>
        }
      />

      <KPIGrid columns={3}>
        <KPICard label="Open Gaps" value={rows.length} tone="warning" />
        <KPICard label="With Matching Program" value={rows.length - unmatched} tone="success" />
        <KPICard label="Needs a Program" value={unmatched} tone="danger" />
      </KPIGrid>

      {error && <Alert tone="danger">{error}</Alert>}

      <DataTable variant="card" clientPaging columns={columns} data={f.filtered} loading={loading} filters={f.controls} emptyMessage="No open gaps — everyone is at required level." />
    </div>
  );
}
