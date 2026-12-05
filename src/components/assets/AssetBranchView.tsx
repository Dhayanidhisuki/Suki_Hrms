/**
 * ESS Asset Desk → Stock by Branch (2026-12-04): assets mapped to headcount,
 * per branch (Unit — Chennai / Hosur):
 *  - a card per branch: headcount, how many of them hold a device, units
 *    with staff / in stock / under repair kept there;
 *  - device type × branch: with staff, in stock, and people in the branch
 *    who have none of that type;
 *  - "Who is missing": the people of a branch without a device type (or
 *    without any asset), with Export Excel.
 * A unit with an employee counts in that employee's branch (assetRegister.ts).
 */

'use client';

import { useMemo, useRef, useState } from 'react';
import { DataTable, EmptyState, ExportExcelButton, PersonCell, SearchableSelect, SectionCard, type Column } from '@/components/ui';
import type { ActiveFilter, Cell } from '@/lib/reportXlsx';
import type { AssetPerson } from '@/lib/assetBook';
import {
  branchSummaries,
  deviceTypeMatrix,
  peopleWithout,
  type AssetBranch,
  type BranchSummary,
  type RegisterRow,
  type TypeBranchCell,
} from '@/lib/assetRegister';

const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 100) : 0);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Stat({ label, value, color }: { label: string; value: number; color?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-lg font-semibold tabular-nums" style={{ color: color ?? 'var(--text-primary)' }}>
        {value}
      </div>
      <div className="text-[11px] leading-tight" style={{ color: 'var(--text-muted)' }}>
        {label}
      </div>
    </div>
  );
}

function BranchCard({ s, onMissing }: { s: BranchSummary; onMissing: () => void }) {
  const cover = pct(s.withAssets, s.headcount);
  return (
    <div className="rounded-xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            {s.name}
          </div>
          <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {plural(s.headcount, 'person', 'people')} working here
          </div>
        </div>
        <div className="text-right">
          <div className="text-2xl font-bold tabular-nums" style={{ color: 'var(--primary)' }}>
            {s.counts.total}
          </div>
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            assets here
          </div>
        </div>
      </div>

      <div className="mt-3">
        <div className="flex justify-between text-xs" style={{ color: 'var(--text-secondary)' }}>
          <span>
            {s.withAssets} of {s.headcount} have an asset
          </span>
          <span className="font-semibold tabular-nums">{cover}%</span>
        </div>
        <div className="mt-1 h-2 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
          <div className="h-full rounded-full" style={{ width: `${cover}%`, backgroundColor: 'var(--primary)' }} />
        </div>
      </div>

      <div className="mt-3 grid grid-cols-4 gap-2">
        <Stat label="With staff" value={s.counts.withEmployee} color="var(--primary)" />
        <Stat label="In stock" value={s.counts.inStock} color="var(--color-success)" />
        <Stat label="Under repair" value={s.counts.repair} color="var(--color-warning)" />
        <Stat label="With leavers" value={s.counts.withLeavers} color={s.counts.withLeavers ? 'var(--color-danger)' : undefined} />
      </div>

      {s.withoutAssets > 0 ? (
        <button type="button" onClick={onMissing} className="mt-3 text-xs font-medium hover:underline" style={{ color: 'var(--color-danger)' }}>
          {plural(s.withoutAssets, 'person', 'people')} without any asset →
        </button>
      ) : (
        s.headcount > 0 && (
          <div className="mt-3 text-xs" style={{ color: 'var(--color-success)' }}>
            Everyone here has an asset
          </div>
        )
      )}
    </div>
  );
}

const th = 'px-3 py-2 text-xs font-semibold whitespace-nowrap';
const td = 'px-3 py-2 text-sm tabular-nums text-center';

function Cells({ c, onWithout }: { c: TypeBranchCell | undefined; onWithout?: () => void }) {
  const v = c ?? { withEmployee: 0, inStock: 0, repair: 0, peopleWithout: 0 };
  return (
    <>
      <td className={td} style={{ borderLeft: '1px solid var(--border-main)', color: v.withEmployee ? 'var(--primary)' : 'var(--text-muted)' }}>
        {v.withEmployee}
      </td>
      <td className={td} style={{ color: v.inStock ? 'var(--color-success)' : 'var(--text-muted)' }}>
        {v.inStock}
        {v.repair > 0 && (
          <span className="ml-1 text-[11px]" style={{ color: 'var(--color-warning)' }}>
            +{v.repair} repair
          </span>
        )}
      </td>
      <td className={td}>
        {v.peopleWithout > 0 && onWithout ? (
          <button type="button" onClick={onWithout} className="font-semibold hover:underline" style={{ color: 'var(--color-danger)' }} title="Show who">
            {v.peopleWithout}
          </button>
        ) : (
          <span style={{ color: 'var(--text-muted)' }}>{v.peopleWithout}</span>
        )}
      </td>
    </>
  );
}

interface AssetBranchViewProps {
  rows: RegisterRow[];
  branches: AssetBranch[];
  employees: AssetPerson[];
  loading: boolean;
}

export default function AssetBranchView({ rows, branches, employees, loading }: AssetBranchViewProps) {
  const summaries = useMemo(() => branchSummaries(rows, branches, employees), [rows, branches, employees]);
  const matrix = useMemo(() => deviceTypeMatrix(rows, summaries, employees), [rows, summaries, employees]);
  const totalHeadcount = useMemo(() => summaries.reduce((n, s) => n + s.headcount, 0), [summaries]);

  const [missBranch, setMissBranch] = useState<number | ''>('');
  const [missType, setMissType] = useState('');
  const missingRef = useRef<HTMLDivElement>(null);
  const missing = useMemo(
    () => peopleWithout(rows, employees, { branch: missBranch === '' ? null : missBranch, deviceType: missType }),
    [rows, employees, missBranch, missType],
  );
  const branchName = (k: number | null) => summaries.find((s) => s.key === k)?.name ?? 'No branch';
  const showMissing = (branch: number | '', deviceType: string) => {
    setMissBranch(branch);
    setMissType(deviceType);
    requestAnimationFrame(() => missingRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  if (!loading && branches.length === 0 && rows.length === 0) {
    return <EmptyState title="No branches yet" description="Branches come from Masters → Unit (Branch / Unit). Add assets to see the stock here." />;
  }

  const missingColumns: Column<AssetPerson>[] = [
    {
      key: 'name',
      label: 'Employee',
      sortValue: (e) => e.name,
      render: (e) => <PersonCell name={e.name} sub={[e.empId !== '-' ? e.empId : null, e.designation].filter(Boolean).join(' · ')} photo={null} />,
    },
    { key: 'department', label: 'Department', sortValue: (e) => e.department ?? '', render: (e) => e.department ?? '—' },
    { key: 'branch', label: 'Branch', sortValue: (e) => e.branch ?? '', render: (e) => e.branch ?? 'No branch' },
  ];
  const what = missType ? `no ${missType}` : 'no asset';
  const where = missBranch === '' ? 'All branches' : branchName(missBranch);
  const exportMissing = (): readonly [string[], Cell[][]] => [
    ['Emp ID', 'Employee', 'Department', 'Designation', 'Branch'],
    missing.map((e) => [e.empId !== '-' ? e.empId : '', e.name, e.department ?? '', e.designation ?? '', e.branch ?? 'No branch']),
  ];
  const missFilters: ActiveFilter[] = [
    { label: 'Branch', value: where },
    { label: 'Missing', value: missType || 'Any asset' },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {summaries.map((s) => (
          <BranchCard key={s.key} s={s} onMissing={() => showMissing(s.key, '')} />
        ))}
      </div>

      <SectionCard
        title="Devices by type and branch"
        description="With staff · in stock (and under repair) · people in the branch who have none of that type. Click a red number to see who."
        flush
      >
        {matrix.length === 0 ? (
          <div className="p-6 text-sm" style={{ color: 'var(--text-muted)' }}>
            No assets yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>
                  <th className={`${th} text-left`} rowSpan={2}>
                    Device type
                  </th>
                  {summaries.map((s) => (
                    <th key={s.key} className={`${th} text-center`} colSpan={3} style={{ borderLeft: '1px solid var(--border-main)' }}>
                      {s.name}
                      <span className="ml-1 font-normal" style={{ color: 'var(--text-muted)' }}>
                        · {s.headcount} people
                      </span>
                    </th>
                  ))}
                  <th className={`${th} text-center`} colSpan={3} style={{ borderLeft: '1px solid var(--border-main)' }}>
                    Total
                    <span className="ml-1 font-normal" style={{ color: 'var(--text-muted)' }}>
                      · {totalHeadcount} people
                    </span>
                  </th>
                </tr>
                <tr style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}>
                  {[...summaries.map((s) => s.key), 'total'].map((k) => (
                    <FragmentHead key={k} />
                  ))}
                </tr>
              </thead>
              <tbody>
                {matrix.map((m) => (
                  <tr key={m.deviceType} style={{ borderTop: '1px solid var(--border-main)' }}>
                    <td className="px-3 py-2 text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                      {m.deviceType}
                    </td>
                    {summaries.map((s) => (
                      <Cells key={s.key} c={m.cells[s.key]} onWithout={() => showMissing(s.key, m.deviceType)} />
                    ))}
                    <Cells c={m.total} onWithout={() => showMissing('', m.deviceType)} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      <div ref={missingRef} className="scroll-mt-4">
        <SectionCard title="Who is missing" description={`People with ${what} — ${where}.`} count={missing.length}>
          <DataTable<AssetPerson>
            columns={missingColumns}
            data={missing}
            loading={loading}
            rowKey={(e) => e.id}
            clientPaging
            clientPageSize={10}
            filters={
              <>
                <div className="w-44">
                  <SearchableSelect
                    value={missBranch}
                    options={[{ value: '', label: 'All branches' }, ...summaries.map((s) => ({ value: s.key, label: s.name }))]}
                    onChange={(v) => setMissBranch(v === '' ? '' : Number(v))}
                    placeholder="All branches"
                  />
                </div>
                <div className="w-48">
                  <SearchableSelect
                    value={missType}
                    options={[{ value: '', label: 'Any asset' }, ...matrix.map((m) => ({ value: m.deviceType, label: `No ${m.deviceType}` }))]}
                    onChange={(v) => setMissType(String(v ?? ''))}
                    placeholder="Any asset"
                  />
                </div>
                <ExportExcelButton
                  source={exportMissing}
                  title={`Who is missing — ${what} — ${where}`}
                  filters={missFilters}
                  variant="secondary"
                  disabled={loading || missing.length === 0}
                />
              </>
            }
            emptyMessage={`Everyone ${missBranch === '' ? '' : `in ${where} `}has ${missType ? `a ${missType}` : 'an asset'}.`}
          />
        </SectionCard>
      </div>
    </div>
  );
}

function FragmentHead() {
  return (
    <>
      <th className={`${th} text-center font-medium`} style={{ borderLeft: '1px solid var(--border-main)' }}>
        With staff
      </th>
      <th className={`${th} text-center font-medium`}>In stock</th>
      <th className={`${th} text-center font-medium`}>Without</th>
    </>
  );
}

