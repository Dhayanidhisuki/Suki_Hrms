/**
 * Headcount Report — employee count by department, employee type,
 * designation, and gender, plus the KUN MIS grid: salary-structure ×
 * department movement (Op. Bal. / Joined / Left / Cl. Bal.) for each month
 * of a financial year.
 */

'use client';

import { useState, useEffect, useCallback, useMemo, Fragment } from 'react';
import { PeriodBadge, DataTable, KPICard, KPIGrid, PageHeader, PreviewButton, SectionCard, SearchableSelect, useToast, type Column, ExportExcelButton, xlsxPreviewSource } from '@/components/ui';
import { ReportChartCard } from '@/components/ui/ReportCharts';
import { ReportTreemap } from '@/components/ui/ReportRanked';
import { ReportLollipopChart, ReportPieChart } from '@/components/ui/ReportVariety';
import Icon from '@/components/layout/NavIcons';
import { UserRound, UsersRound, UserRoundGroup } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { usePersistedState } from '@/hooks/usePersistedState';

interface ReportData {
  asOfDate: string;
  totalHeadcount: number;
  byDepartment: Array<{ department: string; count: number }>;
  byEmployeeType: Array<{ employeeType: string; count: number }>;
  byDesignation: Array<{ designation: string; count: number }>;
  byGender: Array<{ gender: string; count: number }>;
}

interface MisCell { op: number; joined: number; left: number; cl: number }
interface MisGroup {
  structure: string;
  itemCount: number;
  rows: Array<{ department: string; cells: MisCell[] }>;
  total: MisCell[];
}
interface MisData {
  mode: 'mis';
  fy: string;
  months: string[];
  groups: MisGroup[];
  grandTotal: MisCell[];
}

interface BreakdownRow { label: string; count: number }

const th = 'px-2 py-1.5 text-center text-[11px] font-semibold whitespace-nowrap';
const tdNum = 'px-2 py-1.5 text-right tabular-nums text-xs whitespace-nowrap';

type CountKind = 'balance' | 'joined' | 'left';
const COUNT_COLOR: Record<CountKind, string> = {
  balance: 'var(--text-muted)',
  joined: 'var(--success)',
  left: 'var(--danger)',
};

/** Headcount figure with a people icon sized to the count — 1 person, 2 people, 3+ a group. Zero stays a plain muted 0. */
function PeopleCount({ n, kind }: { n: number; kind: CountKind }) {
  if (!n) return <span style={{ color: 'var(--text-muted)', opacity: 0.6 }}>0</span>;
  const PeopleIcon = n === 1 ? UserRound : n === 2 ? UsersRound : UserRoundGroup;
  return (
    <span className="inline-flex items-center justify-end gap-1">
      <PeopleIcon size={13} strokeWidth={2} style={{ color: COUNT_COLOR[kind] }} aria-hidden />
      <span>{n}</span>
    </span>
  );
}

/** Employees-list filter each breakdown opens, and the org-options table that names its ids. */
const DRILL: Record<string, { param: string; table: string }> = {
  Department: { param: 'departmentId', table: 'Department' },
  EmployeeType: { param: 'employeeTypeId', table: 'EmployeeType' },
  Designation: { param: 'designationId', table: 'Designation' },
};
const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

export default function HeadcountReportPage() {
  const router = useRouter();
  const [data, setData] = useState<ReportData | null>(null);
  // name → id for each drill-down filter (same lists the Employees page uses).
  const [orgIds, setOrgIds] = useState<Record<string, Map<string, number>>>({});
  useEffect(() => {
    let alive = true;
    void Promise.all(
      Object.values(DRILL).map(async ({ table }) => {
        try {
          const res = await fetch(`/api/org-options?table=${table}`);
          const list: Array<{ id: number; name: string }> = res.ok ? await res.json() : [];
          return [table, new Map(list.map((o) => [norm(o.name), o.id]))] as const;
        } catch {
          return [table, new Map<string, number>()] as const;
        }
      }),
    ).then((pairs) => {
      if (alive) setOrgIds(Object.fromEntries(pairs));
    });
    return () => {
      alive = false;
    };
  }, []);
  const [loading, setLoading] = useState(true);
  const [mis, setMis] = useState<MisData | null>(null);
  const [misLoading, setMisLoading] = useState(false);
  const now = new Date();
  const currentFyStart = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  const [fy, setFy] = usePersistedState<number>('fy', currentFyStart);
  const toast = useToast();

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/reports/headcount');
      if (!res.ok) throw new Error('Failed');
      setData(await res.json());
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Error'); }
    finally { setLoading(false); }
  }, [toast]);

  const fetchMis = useCallback(async (fyStart: number) => {
    setMisLoading(true);
    try {
      const res = await fetch(`/api/reports/headcount?fy=${fyStart}`);
      if (!res.ok) throw new Error('Failed');
      setMis(await res.json());
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Error'); }
    finally { setMisLoading(false); }
  }, [toast]);

  // Defer fetch state updates out of the effect's synchronous pass
  // (react-hooks/set-state-in-effect).
  useEffect(() => { queueMicrotask(() => void fetchData()); }, [fetchData]);
  useEffect(() => { queueMicrotask(() => void fetchMis(fy)); }, [fy, fetchMis]);

  // A treemap stays readable up to ~12 tiles: past that, the smallest
  // departments fold into one "Other" tile (the full list is in the table below).
  const deptChartData = useMemo(() => {
    const sorted = (data?.byDepartment ?? [])
      .map((d) => ({ name: d.department, count: d.count }))
      .sort((a, b) => b.count - a.count);
    if (sorted.length <= 12) return sorted;
    const rest = sorted.slice(11);
    return [
      ...sorted.slice(0, 11),
      { name: `Other (${rest.length} departments)`, count: rest.reduce((s, d) => s + d.count, 0) },
    ];
  }, [data]);
  const genderDonutData = useMemo(
    () => (data?.byGender ?? []).map((g) => ({ name: g.gender, value: g.count })),
    [data]
  );
  const employeeTypeChartData = useMemo(
    () => (data?.byEmployeeType ?? []).map((t) => ({ name: t.employeeType, count: t.count })),
    [data]
  );

  const breakdownColumns = useMemo<Column<BreakdownRow>[]>(() => [
    { key: 'label', label: 'Name', render: (r) => <span className="capitalize">{r.label}</span> },
    { key: 'count', label: 'Count', numeric: true, numericValue: (r) => r.count, render: (r) => <span className="font-medium">{r.count}</span> },
  ], []);

  const renderBreakdown = (title: string, data: Array<{ [key: string]: string | number }>, labelKey: string) => {
    const rows: BreakdownRow[] = data.map((item) => ({
      label: String(item[labelKey.toLowerCase()] ?? item[Object.keys(item)[0]]),
      count: Number(item.count),
    }));
    // Bar chart beside the table: largest first, one bar per row (the table
    // pages after 10 rows; the chart always shows them all).
    // Click a row (or its bar) → the Employees list filtered to it. Gender has
    // no filter on that page, so its rows stay plain.
    const drill = DRILL[labelKey];
    const hrefFor = (label: string) => {
      const id = drill ? orgIds[drill.table]?.get(norm(label)) : undefined;
      return drill && id ? `/employees?${drill.param}=${id}` : null;
    };
    const openRow = (label: string) => {
      const href = hrefFor(label);
      if (href) router.push(href);
    };
    const clickable = Boolean(drill && orgIds[drill.table]?.size);
    const bars = [...rows]
      .sort((a, b) => b.count - a.count)
      .map((r) => ({ name: r.label.replace(/\b\w/g, (c) => c.toUpperCase()), label: r.label, count: r.count }));
    return (
      <SectionCard title={title} count={rows.length} flush>
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          {bars.length > 0 && (
            <div className="border-b p-4 lg:border-b-0 lg:border-r" style={{ borderColor: 'var(--border-main)' }}>
              <div style={{ height: 320 }}>
                <ReportPieChart
                  data={bars}
                  nameKey="name"
                  valueKey="count"
                  shades
                  onSliceClick={clickable ? (bar) => openRow((bar as { label: string }).label) : undefined}
                />
              </div>
            </div>
          )}
          <div className="min-w-0">
            <DataTable
              columns={breakdownColumns.map((c, i) => (i === 0 ? { ...c, label: labelKey } : c))}
              data={rows}
              rowKey={(r) => r.label}
              onRowClick={clickable ? (r) => openRow(r.label) : undefined}
              clientPaging={rows.length > 10}
              zebra
              emptyMessage="No data."
            />
          </div>
        </div>
      </SectionCard>
    );
  };

  const renderMis = () => {
    if (!mis) return null;
    const cellRow = (cells: MisCell[], bold = false) =>
      cells.flatMap((c, i) => [
        <td key={`${i}-o`} className={tdNum} style={{ fontWeight: bold ? 700 : 400 }}><PeopleCount n={c.op} kind="balance" /></td>,
        <td key={`${i}-j`} className={tdNum} style={{ fontWeight: bold ? 700 : 400 }}><PeopleCount n={c.joined} kind="joined" /></td>,
        <td key={`${i}-l`} className={tdNum} style={{ fontWeight: bold ? 700 : 400 }}><PeopleCount n={c.left} kind="left" /></td>,
        <td key={`${i}-c`} className={tdNum} style={{ fontWeight: bold ? 700 : 400 }}><PeopleCount n={c.cl} kind="balance" /></td>,
      ]);
    return (
      <div className="overflow-x-auto">
        <table className="w-full text-xs" style={{ minWidth: 1400 }}>
          <thead>
            <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
              <th className={`${th} text-left sticky left-0`} style={{ backgroundColor: 'var(--bg-hover)' }} rowSpan={2}>Sal Structure</th>
              <th className={`${th} text-left`} rowSpan={2}>Department</th>
              {mis.months.map((m) => (
                <th key={m} className={th} colSpan={4} style={{ borderLeft: '1px solid var(--border-main)' }}>{m}</th>
              ))}
            </tr>
            <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
              {mis.months.map((m) => (
                ['Op. Bal.', 'Joined', 'Left', 'Cl. Bal.'].map((s, i) => (
                  <th key={`${m}-${s}`} className={th} style={i === 0 ? { borderLeft: '1px solid var(--border-main)' } : undefined}>{s}</th>
                ))
              ))}
            </tr>
          </thead>
          <tbody>
            {mis.groups.map((g) => (
              <Fragment key={g.structure}>
                <tr style={{ backgroundColor: 'var(--bg-subtle)', borderTop: '1px solid var(--border-main)' }}>
                  <td colSpan={2 + mis.months.length * 4} className="px-2 py-1.5 text-xs font-semibold sticky left-0" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                    {g.structure} : {g.itemCount} Item(s)
                  </td>
                </tr>
                {g.rows.map((r) => (
                  <tr key={`${g.structure}-${r.department}`} style={{ borderTop: '1px solid var(--border-main)' }}>
                    <td className="px-2 py-1.5 text-xs sticky left-0" style={{ backgroundColor: 'var(--bg-card)' }}>{g.structure}</td>
                    <td className="px-2 py-1.5 text-xs" style={{ borderRight: '1px solid var(--border-main)' }}>{r.department}</td>
                    {cellRow(r.cells)}
                  </tr>
                ))}
                <tr style={{ borderTop: '1px solid var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                  <td className="px-2 py-1.5 text-xs sticky left-0" style={{ backgroundColor: 'var(--bg-subtle)' }} />
                  <td className="px-2 py-1.5 text-xs font-bold" style={{ borderRight: '1px solid var(--border-main)' }}>Total</td>
                  {cellRow(g.total, true)}
                </tr>
              </Fragment>
            ))}
            <tr style={{ borderTop: '2px solid var(--border-main)', backgroundColor: 'var(--bg-hover)' }}>
              <td className="px-2 py-1.5 text-xs sticky left-0" style={{ backgroundColor: 'var(--bg-hover)' }} />
              <td className="px-2 py-1.5 text-xs font-bold" style={{ borderRight: '1px solid var(--border-main)' }}>Grand Total</td>
              {cellRow(mis.grandTotal, true)}
            </tr>
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Reports"
        title="Headcount Report"
        description="Employee count by department, employee type, designation, and gender — plus the FY MIS movement grid."
        actions={
          <>
            <PeriodBadge kind="fy" />
            <PreviewButton source={xlsxPreviewSource('/api/reports/headcount?format=csv', { title: 'Headcount Report', fileName: 'headcount.xlsx' })} title="Headcount Report" fileName={'headcount.xlsx'} />
            <ExportExcelButton source={'/api/reports/headcount?format=csv'} title={'Headcount Report'} fileName={'headcount.xlsx'} variant="primary" size="sm" />
          </>
        }
      />
      {loading ? <div className="text-sm" style={{ color: 'var(--text-muted)' }}>Loading…</div> : data ? (
        <div className="space-y-4">
          <KPIGrid columns={4}>
            <KPICard label="Total Headcount" value={data.totalHeadcount} subtitle={`As of ${data.asOfDate}`} tone="accent" icon={<Icon name="employee" />} />
          </KPIGrid>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <ReportChartCard title="Headcount by Department">
              <ReportTreemap data={deptChartData} labelKey="name" valueKey="count" />
            </ReportChartCard>
            <ReportChartCard title="Headcount by Gender">
              <ReportPieChart data={genderDonutData} nameKey="name" valueKey="value" centerText="employees" shades />
            </ReportChartCard>
          </div>
          <ReportChartCard title="Headcount by Employee Type" height={220}>
            <ReportLollipopChart data={employeeTypeChartData} xKey="name" yKey="count" seriesName="Employees" />
          </ReportChartCard>
          {renderBreakdown('By Department', data.byDepartment as Array<{ [key: string]: string | number }>, 'Department')}
          {renderBreakdown('By Employee Type', data.byEmployeeType as Array<{ [key: string]: string | number }>, 'EmployeeType')}
          {renderBreakdown('By Designation', data.byDesignation as Array<{ [key: string]: string | number }>, 'Designation')}
          {renderBreakdown('By Gender', data.byGender as Array<{ [key: string]: string | number }>, 'Gender')}
        </div>
      ) : null}

      <SectionCard
        title="MIS Report (Employee HeadCount Report)"
        description="Salary structure × department movement per month — opening balance, joined, left, closing balance."
        actions={
          <div className="flex items-end gap-2">
            <div className="w-44">
              <SearchableSelect
                options={Array.from({ length: 5 }, (_, i) => {
                  const y = currentFyStart - i;
                  return { label: `FY ${y}-${String(y + 1).slice(-2)}`, value: y };
                })}
                value={fy}
                onChange={(v) => setFy(Number(v))}
              />
            </div>
            <PreviewButton source={xlsxPreviewSource(`/api/reports/headcount?fy=${fy}&format=csv`, { title: `MIS Headcount — FY ${fy}-${String(fy + 1).slice(-2)}`, fileName: `headcount-mis-${fy}.xlsx` })} title={`MIS Headcount — FY ${fy}-${String(fy + 1).slice(-2)}`} fileName={`headcount-mis-${fy}.xlsx`} />
            <ExportExcelButton source={`/api/reports/headcount?fy=${fy}&format=csv`} title={`MIS Headcount — FY ${fy}-${String(fy + 1).slice(-2)}`} fileName={`headcount-mis-${fy}.xlsx`} variant="secondary" size="sm" />
          </div>
        }
        flush
      >
        {misLoading ? <div className="px-4 py-6 text-sm" style={{ color: 'var(--text-muted)' }}>Loading…</div> : renderMis()}
      </SectionCard>
    </div>
  );
}
