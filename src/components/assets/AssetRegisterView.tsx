/**
 * ESS Asset Desk → Asset Register (2026-12-04): every asset the company has —
 * register units (tagged, added here or by bulk upload) and devices entered
 * on an employee's Assets tab before the register (no tag yet) — with its
 * branch, status and who has it. Status pills, branch / asset-type filters,
 * search, Export Excel; + Add Asset, Bulk Upload and Download Template; per
 * row Allocate (in stock), Edit and Delete (never given out).
 *
 * <StockKpiRow> — total assets, with employees, in stock, under repair, and
 * still with people who left; shared with the Stock by Branch tab.
 */

'use client';

import { useMemo, useState } from 'react';
import { Archive, Boxes, Download, PackagePlus, Pencil, Trash2, Upload, UserX, Users, Wrench } from 'lucide-react';
import {
  Button,
  CodePill,
  DataTable,
  ExportExcelButton,
  ModuleKpiRow,
  PersonCell,
  RowAction,
  SearchableSelect,
  StatusPillTabs,
  ValueChip,
  chipColor,
  type Column,
  type ModuleKpiItem,
} from '@/components/ui';
import { formatDate } from '@/lib/format-date';
import type { ActiveFilter, Cell } from '@/lib/reportXlsx';
import { STATE_LABEL, branchKey, stockCounts, type AssetBranch, type AssetState, type RegisterRow } from '@/lib/assetRegister';

type StateFilter = 'all' | AssetState;

const dash = <span style={{ color: 'var(--text-muted)' }}>—</span>;
const join = (parts: (string | null | undefined)[], sep: string) => parts.filter(Boolean).join(sep);
const money = (v: string | null | undefined) =>
  v === null || v === undefined || v === '' ? '' : `₹${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export const STATE_COLOR: Record<AssetState, string> = {
  WITH_EMPLOYEE: 'var(--primary)',
  IN_STOCK: 'var(--color-success)',
  REPAIR: 'var(--color-warning)',
  RETIRED: 'var(--text-muted)',
};

export function StateChip({ state }: { state: AssetState }) {
  return <ValueChip value={STATE_LABEL[state]} color={STATE_COLOR[state]} />;
}

export function StockKpiRow({ rows, branches, typeCount }: { rows: RegisterRow[]; branches: AssetBranch[]; typeCount: number }) {
  const c = useMemo(() => stockCounts(rows), [rows]);
  const stockByBranch = useMemo(() => {
    const m = new Map<number, number>();
    for (const r of rows) if (r.state === 'IN_STOCK') m.set(branchKey(r.branchId), (m.get(branchKey(r.branchId)) ?? 0) + 1);
    return branches
      .filter((b) => m.get(b.id))
      .map((b) => `${b.name.replace(/\s*\(.*\)$/, '')} ${m.get(b.id)}`)
      .join(' · ');
  }, [rows, branches]);
  const items: ModuleKpiItem[] = [
    { id: 'total', label: 'Total assets', value: c.total, subtext: `${plural(typeCount, 'asset type')} · retired not counted`, icon: Boxes },
    {
      id: 'with',
      label: 'With employees',
      value: c.withEmployee,
      subtext: c.untagged ? `${c.untagged} not tagged yet (from Assets tab)` : 'All tagged in the register',
      icon: Users,
    },
    { id: 'stock', label: 'In stock', value: c.inStock, subtext: stockByBranch || 'Nothing in the store', icon: Archive },
    { id: 'repair', label: 'Under repair', value: c.repair, subtext: c.retired ? `${c.retired} retired` : 'None retired', icon: Wrench },
    c.withLeavers > 0
      ? { id: 'leavers', label: 'With people who left', value: c.withLeavers, badge: { label: 'Take back', type: 'danger' }, subtext: 'Employee is inactive', icon: UserX }
      : { id: 'leavers', label: 'With people who left', value: 0, subtext: 'None to take back', icon: UserX },
  ];
  return <ModuleKpiRow items={items} columns={5} />;
}

interface AssetRegisterViewProps {
  rows: RegisterRow[];
  branches: AssetBranch[];
  assetTypes: { id: number; name: string }[];
  loading: boolean;
  onAdd: () => void;
  onBulk: () => void;
  onTemplate: () => void;
  templateBusy?: boolean;
  /** A register unit → Edit Asset; a device with no tag → its allocation. */
  onEdit: (r: RegisterRow) => void;
  onDelete: (r: RegisterRow) => void;
  onAllocate: (r: RegisterRow) => void;
}

export default function AssetRegisterView({ rows, branches, assetTypes, loading, onAdd, onBulk, onTemplate, templateBusy, onEdit, onDelete, onAllocate }: AssetRegisterViewProps) {
  const [state, setState] = useState<StateFilter>('all');
  const [branch, setBranch] = useState<number | ''>('');
  const [typeId, setTypeId] = useState<number | ''>('');
  const [search, setSearch] = useState('');
  const today = new Date().toISOString().slice(0, 10);

  const branchOptions = useMemo(() => {
    const list = branches.map((b) => ({ value: b.id, label: b.name }));
    if (rows.some((r) => r.branchId === null)) list.push({ value: 0, label: 'No branch' });
    return list;
  }, [branches, rows]);

  // Counts for the pills follow the branch, type and search filters.
  const base = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (branch !== '' && branchKey(r.branchId) !== branch) return false;
      if (typeId && r.assetMasterId !== typeId) return false;
      if (!q) return true;
      return [r.assetTag, r.assetTypeName, r.deviceType, r.serialNumber, r.make, r.model, r.branchName, r.holder?.name, r.holder?.empId, r.item?.vendor, r.item?.invoiceNo]
        .some((v) => (v ?? '').toLowerCase().includes(q));
    });
  }, [rows, branch, typeId, search]);

  const counts = useMemo(() => {
    const c: Record<StateFilter, number> = { all: 0, WITH_EMPLOYEE: 0, IN_STOCK: 0, REPAIR: 0, RETIRED: 0 };
    for (const r of base) {
      c[r.state]++;
      if (r.state !== 'RETIRED') c.all++;
    }
    return c;
  }, [base]);

  const shown = useMemo(
    () =>
      base
        .filter((r) => (state === 'all' ? r.state !== 'RETIRED' : r.state === state))
        .sort((a, b) => (a.assetTag ?? '￿').localeCompare(b.assetTag ?? '￿', undefined, { numeric: true }) || a.assetTypeName.localeCompare(b.assetTypeName)),
    [base, state],
  );

  const columns: Column<RegisterRow>[] = [
    {
      key: 'assetTag',
      label: 'Asset Tag',
      sortValue: (r) => r.assetTag ?? '',
      render: (r) => (r.assetTag ? <CodePill value={r.assetTag} query={search} /> : <span className="text-xs" style={{ color: 'var(--text-muted)' }}>No tag · Assets tab</span>),
    },
    {
      key: 'assetType',
      label: 'Asset Type',
      sortValue: (r) => r.assetTypeName,
      render: (r) => (
        <span className="flex flex-col gap-0.5">
          <ValueChip value={r.assetTypeName} color={chipColor(r.deviceType)} query={search} />
          {r.deviceType !== r.assetTypeName && (
            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {r.deviceType}
            </span>
          )}
        </span>
      ),
    },
    { key: 'serialNumber', label: 'Serial Number', sortValue: (r) => r.serialNumber ?? '', render: (r) => r.serialNumber || dash },
    { key: 'makeModel', label: 'Make / Model', render: (r) => join([r.make, r.model], ' ') || dash },
    { key: 'specs', label: 'RAM / ROM · OS', render: (r) => join([join([r.ram, r.rom], ' / '), r.os], ' · ') || dash },
    { key: 'branch', label: 'Branch', sortValue: (r) => r.branchName, render: (r) => <ValueChip value={r.branchName} color={chipColor(r.branchName)} /> },
    { key: 'state', label: 'Status', sortValue: (r) => STATE_LABEL[r.state], render: (r) => <StateChip state={r.state} /> },
    {
      key: 'holder',
      label: 'With',
      sortValue: (r) => r.holder?.name ?? '',
      render: (r) =>
        r.holder ? (
          <span className="flex min-w-0 items-center gap-2">
            <PersonCell name={r.holder.name} sub={join([r.holder.empId !== '-' ? r.holder.empId : null, r.holder.department], ' · ')} query={search} photo={null} />
            {!r.holder.isActive && <ValueChip value="Left" color="var(--color-danger)" />}
          </span>
        ) : (
          dash
        ),
    },
    {
      key: 'purchase',
      label: 'Purchased',
      sortValue: (r) => r.item?.purchaseDate ?? '',
      render: (r) => join([r.item?.purchaseDate ? formatDate(r.item.purchaseDate) : null, money(r.item?.purchaseValue ?? r.allocation?.assetValue)], ' · ') || dash,
    },
    {
      key: 'warranty',
      label: 'Warranty',
      sortValue: (r) => r.item?.warrantyUntil ?? '',
      render: (r) => {
        const w = r.item?.warrantyUntil;
        if (!w) return dash;
        const over = w.slice(0, 10) < today;
        return <span style={over ? { color: 'var(--color-danger)' } : undefined}>{formatDate(w)}{over && ' · over'}</span>;
      },
    },
  ];

  const branchLabel = branch === '' ? '' : (branchOptions.find((b) => b.value === branch)?.label ?? '');
  const exportTable = (): readonly [string[], Cell[][]] => [
    ['Asset Tag', 'Asset Type', 'Device Type', 'Serial Number', 'Make', 'Model', 'RAM', 'ROM', 'OS', 'Branch', 'Status', 'Emp ID', 'With Employee', 'Employee Status', 'Purchase Date', 'Purchase Value', 'Vendor', 'Invoice No', 'Warranty Until', 'Notes'],
    shown.map((r) => [
      r.assetTag ?? '',
      r.assetTypeName,
      r.deviceType,
      r.serialNumber ?? '',
      r.make ?? '',
      r.model ?? '',
      r.ram ?? '',
      r.rom ?? '',
      r.os ?? '',
      r.branchName,
      STATE_LABEL[r.state],
      r.holder && r.holder.empId !== '-' ? r.holder.empId : '',
      r.holder?.name ?? '',
      r.holder ? (r.holder.isActive ? 'Active' : 'Left') : '',
      r.item?.purchaseDate?.slice(0, 10) ?? '',
      r.item?.purchaseValue ?? r.allocation?.assetValue ?? '',
      r.item?.vendor ?? '',
      r.item?.invoiceNo ?? '',
      r.item?.warrantyUntil?.slice(0, 10) ?? '',
      r.item?.notes ?? r.allocation?.notes ?? '',
    ]),
  ];
  const exportFilters: ActiveFilter[] = [
    { label: 'Status', value: state === 'all' ? 'All (not retired)' : STATE_LABEL[state] },
    ...(branchLabel ? [{ label: 'Branch', value: branchLabel }] : []),
    ...(typeId ? [{ label: 'Asset type', value: assetTypes.find((t) => t.id === typeId)?.name ?? '' }] : []),
    ...(search.trim() ? [{ label: 'Search', value: search.trim() }] : []),
  ];

  const filters = (
    <>
      <StatusPillTabs<StateFilter>
        items={[
          { value: 'all', label: 'All', count: counts.all },
          { value: 'WITH_EMPLOYEE', label: 'With Employee', count: counts.WITH_EMPLOYEE },
          { value: 'IN_STOCK', label: 'In Stock', count: counts.IN_STOCK },
          { value: 'REPAIR', label: 'Under Repair', count: counts.REPAIR },
          { value: 'RETIRED', label: 'Retired', count: counts.RETIRED },
        ]}
        value={state}
        onChange={setState}
        idPrefix="asset-register-state"
      />
      <div className="w-44">
        <SearchableSelect
          value={branch}
          options={[{ value: '', label: 'All branches' }, ...branchOptions]}
          onChange={(v) => setBranch(v === '' ? '' : Number(v))}
          placeholder="All branches"
        />
      </div>
      <div className="w-48">
        <SearchableSelect
          value={typeId}
          options={[{ value: '', label: 'All asset types' }, ...assetTypes.map((t) => ({ value: t.id, label: t.name }))]}
          onChange={(v) => setTypeId(v === '' ? '' : Number(v))}
          placeholder="All asset types"
        />
      </div>
      <ExportExcelButton
        source={exportTable}
        title={`Asset Register — ${state === 'all' ? 'All' : STATE_LABEL[state]}`}
        filters={exportFilters}
        variant="secondary"
        disabled={loading || shown.length === 0}
      />
    </>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onTemplate} disabled={loading || templateBusy}>
          <Download size={15} className="mr-1.5" />
          {templateBusy ? 'Preparing…' : 'Download Template'}
        </Button>
        <Button variant="secondary" size="sm" onClick={onBulk} disabled={loading}>
          <Upload size={15} className="mr-1.5" />
          Bulk Upload
        </Button>
        <Button size="sm" onClick={onAdd} disabled={loading}>
          + Add Asset
        </Button>
      </div>
      <DataTable<RegisterRow>
        columns={columns}
        data={shown}
        loading={loading}
        rowKey={(r) => r.key}
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search tag, serial, type, employee, vendor…"
        filters={filters}
        clientPaging
        clientPageSize={25}
        renderRowActions={(r) => (
          <span className="inline-flex items-center gap-1">
            {r.item && r.state === 'IN_STOCK' && (
              <RowAction label={`Allocate ${r.assetTag} to an employee`} onClick={() => onAllocate(r)}>
                <PackagePlus size={15} strokeWidth={2} />
              </RowAction>
            )}
            <RowAction label={r.item ? `Edit ${r.assetTag}` : 'Edit this allocation'} onClick={() => onEdit(r)}>
              <Pencil size={15} strokeWidth={2} />
            </RowAction>
            {r.item && !r.everAllocated && (
              <RowAction label={`Delete ${r.assetTag}`} tone="danger" onClick={() => onDelete(r)}>
                <Trash2 size={15} strokeWidth={2} />
              </RowAction>
            )}
          </span>
        )}
        emptyMessage={rows.length === 0 ? 'No assets yet. Use + Add Asset or Bulk Upload.' : 'Nothing matches these filters.'}
        variant="card"
      />
    </div>
  );
}
