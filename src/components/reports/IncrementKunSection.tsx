/**
 * Reports > Business > Increment — the KUN increment report: for every
 * salary revision effective in the picked period, the employee's old
 * structure beside the new one. The revision-request register above stays
 * as the workflow view.
 */

'use client';

import { useState, useMemo } from 'react';
import { Button, PreviewButton, SearchableSelect, SectionCard, useToast, ExportExcelButton, xlsxPreviewSource } from '@/components/ui';
import { exportMatch } from '@/lib/reportXlsx';
import { useReportExportOrder } from '@/components/ui/ReportColumnPicker';
import { inr } from '@/lib/payrollSummaryTypes';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { EMP_ID_LABEL } from '@/lib/employeeId';
import { usePersistedState } from '@/hooks/usePersistedState';

interface IncrementRow {
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  doj: string | null;
  department: string | null;
  designation: string | null;
  effectiveFrom: string;
  effectiveMonth: string;
  oldComponents: number[];
  newComponents: number[];
  oldGross: number;
  newGross: number;
  difference: number;
}

interface IncrementData {
  period: string;
  heads: string[];
  headTypes: string[];
  rows: IncrementRow[];
}

const th = 'px-2 py-1.5 text-[11px] font-semibold whitespace-nowrap';
const thN = `${th} text-right`;
const td = 'px-2 py-1.5 text-xs whitespace-nowrap';
const tdN = `${td} text-right tabular-nums`;

const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

export default function IncrementKunSection() {
  const toast = useToast();
  const now = new Date();
  const yearStart = new Date(now.getFullYear(), 0, 1);
  const [fromMonth, setFromMonth] = usePersistedState('fromMonth', ym(yearStart));
  const [toMonth, setToMonth] = usePersistedState('toMonth', ym(now));
  const [data, setData] = useState<IncrementData | null>(null);
  const [loading, setLoading] = useState(false);
  // Excel drops the columns hidden on screen. The file splits each head into
  // Old / New columns; both follow the one "HEAD (old → new)" screen column.
  const exportOrder = useReportExportOrder();
  const arrangeCsv = exportOrder.csv({
    aliases: Object.fromEntries([
      ['Effective from', 'Effective'],
      ...(data?.heads ?? []).flatMap((h) => [[`Old ${h}`, `${h} (old → new)`], [`New ${h}`, `${h} (old → new)`]]),
    ]),
  });

  const monthOptions = useMemo(() => {
    const opts: { label: string; value: string }[] = [];
    for (let i = 0; i < 24; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      opts.push({ label: d.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }), value: ym(d) });
    }
    return opts;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Department / designation come from the row; employee type from the directory.
  const directory = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<IncrementRow>[]>(() => [
    { key: 'department', label: 'Departments', get: (r) => r.department },
    { key: 'designation', label: 'Designations', get: (r) => r.designation },
    ...(directory.byId.size > 0
      ? ([{ key: 'employeeType', label: 'Employee Types', get: (r) => directory.byId.get(r.employeeId)?.employeeType }] as FilterDef<IncrementRow>[])
      : []),
  ], [directory]);
  const tableFilters = useTableFilters(data?.rows ?? [], filterDefs);

  const load = async (from: string, to: string) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/business/increment?fromMonth=${from}&toMonth=${to}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load increment report');
      setData(j);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load increment report');
      setData(null);
    } finally {
      setLoading(false);
    }
  };

  return (
    <SectionCard
      title="Increment Report (before / after structure)"
      description="Revisions effective in the period — old component amounts beside the new ones. Export CSV matches the KUN INC grid."
      actions={
        <div className="flex items-end gap-2">
          <div className="w-36">
            <SearchableSelect options={monthOptions} value={fromMonth} onChange={(v) => setFromMonth(String(v))} />
          </div>
          <span className="pb-2 text-xs" style={{ color: 'var(--text-muted)' }}>to</span>
          <div className="w-36">
            <SearchableSelect options={monthOptions} value={toMonth} onChange={(v) => setToMonth(String(v))} />
          </div>
          <Button variant="secondary" size="sm" onClick={() => void load(fromMonth, toMonth)}>Load</Button>
          {data && (
            <>
              <PreviewButton source={xlsxPreviewSource(`/api/reports/business/increment?fromMonth=${fromMonth}&toMonth=${toMonth}&format=csv`, { title: `Increment Report — ${fromMonth} to ${toMonth}`, fileName: `increment-${fromMonth}-${toMonth}.xlsx` , filters: tableFilters.active, match: exportMatch(data?.rows ?? [], tableFilters.filtered), arrange: arrangeCsv })} title={`Increment Report — ${fromMonth} to ${toMonth}`} fileName={`increment-${fromMonth}-${toMonth}.xlsx`} />
              <ExportExcelButton source={`/api/reports/business/increment?fromMonth=${fromMonth}&toMonth=${toMonth}&format=csv`} title={`Increment Report — ${fromMonth} to ${toMonth}`} fileName={`increment-${fromMonth}-${toMonth}.xlsx`} variant="secondary" size="sm" filters={tableFilters.active} match={exportMatch(data?.rows ?? [], tableFilters.filtered)} arrange={arrangeCsv} />
            </>
          )}
        </div>
      }
      flush
    >
      {loading && <div className="px-4 py-6 text-sm" style={{ color: 'var(--text-muted)' }}>Loading…</div>}
      {!loading && !data && <div className="px-4 py-6 text-sm" style={{ color: 'var(--text-muted)' }}>Pick a period and load.</div>}
      {data && data.rows.length === 0 && <div className="px-4 py-6 text-sm" style={{ color: 'var(--text-muted)' }}>No revisions effective in {data.period}.</div>}
      {data && data.rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3" style={{ borderColor: 'var(--border-main)' }}>
          {tableFilters.controls}
        </div>
      )}
      {data && data.rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-xs" style={{ minWidth: 1100 }}>
            <thead>
              <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                <th className={th}>{EMP_ID_LABEL}</th>
                <th className={th}>Name</th>
                <th className={th}>DOJ</th>
                <th className={th}>Department</th>
                <th className={th}>Designation</th>
                <th className={th}>Effective</th>
                {data.heads.map((h) => <th key={h} className={thN}>{h} (old → new)</th>)}
                <th className={thN}>Old Gross</th>
                <th className={thN}>New Gross</th>
                <th className={thN}>Difference</th>
              </tr>
            </thead>
            <tbody>
              {tableFilters.filtered.map((r, i) => (
                <tr key={`${r.employeeId}-${i}`} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
                  <td className={`${td} font-mono`}>{r.employeeCode}</td>
                  <td className={td}>{r.employeeName}</td>
                  <td className={td}>{r.doj ?? '—'}</td>
                  <td className={td}>{r.department ?? '—'}</td>
                  <td className={td}>{r.designation ?? '—'}</td>
                  <td className={td}>{r.effectiveMonth}</td>
                  {r.oldComponents.map((o, ci) => (
                    <td key={ci} className={tdN}>
                      {inr(o)} <span style={{ color: 'var(--text-muted)' }}>→</span> <span className="font-medium">{inr(r.newComponents[ci])}</span>
                    </td>
                  ))}
                  <td className={tdN}>{inr(r.oldGross)}</td>
                  <td className={`${tdN} font-semibold`}>{inr(r.newGross)}</td>
                  <td className={`${tdN} font-semibold`} style={{ color: r.difference >= 0 ? 'var(--accent)' : 'var(--danger, #b91c1c)' }}>{inr(r.difference)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </SectionCard>
  );
}
