/**
 * The asset book on screen, shared by the ESS Asset Desk and the admin
 * Dashboard → Asset Overview:
 *
 *  - <AssetKpiRow> — devices with employees, employees holding them, who
 *    holds two or more (and the most), overdue returns, returned.
 *  - <AssetBoard>  — By Employee (one row per person with how many devices
 *    they hold and which, expanding to each device) or All Assets (one row
 *    per device), with search, status and asset-type filters.
 *
 * Edit / delete / allocate appear only when the page passes their handlers
 * (the Asset Desk); without them the board is read-only (the dashboard).
 */

'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { CalendarClock, Camera, ChevronDown, Layers, Package, PackagePlus, RotateCcw, Users } from 'lucide-react';
import {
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
import {
  assetStats,
  groupByEmployee,
  isOverdue,
  todayIso,
  type AssetAllocationRow,
  type AssetHolder,
  type AssetPerson,
} from '@/lib/assetBook';

type View = 'people' | 'assets';
type Status = 'active' | 'returned' | 'all';

const dash = <span style={{ color: 'var(--text-muted)' }}>—</span>;
const join = (parts: (string | null)[], sep: string) => parts.filter(Boolean).join(sep);
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const personSub = (e: AssetPerson) => join([e.empId && e.empId !== '-' ? e.empId : null, e.designation ?? e.department], ' · ');

export function AssetKpiRow({ allocations, activeEmployees }: { allocations: AssetAllocationRow[]; activeEmployees: number }) {
  const s = useMemo(() => assetStats(allocations, todayIso()), [allocations]);
  const items: ModuleKpiItem[] = [
    { id: 'held', label: 'Devices with employees', value: s.held, subtext: plural(s.typeCount, 'asset type'), icon: Package },
    { id: 'holders', label: 'Employees with assets', value: s.holders, subtext: `of ${activeEmployees} active employees`, icon: Users },
    {
      id: 'multi',
      label: 'Holding 2+ devices',
      value: s.multi,
      subtext: s.top && s.top.count > 1 ? `Most: ${s.top.name} (${s.top.count})` : 'No one holds more than one',
      icon: Layers,
    },
    s.overdue > 0
      ? { id: 'overdue', label: 'Return overdue', value: s.overdue, badge: { label: 'Follow up', type: 'danger' }, subtext: 'past the return-by date', icon: CalendarClock }
      : { id: 'overdue', label: 'Return overdue', value: 0, subtext: 'None past the return-by date', icon: CalendarClock },
    { id: 'returned', label: 'Returned', value: s.returned, subtext: 'Taken back, kept as history', icon: RotateCcw },
  ];
  return <ModuleKpiRow items={items} columns={5} />;
}

function DeviceCount({ n, returned }: { n: number; returned: boolean }) {
  return (
    <span
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums"
      style={{
        backgroundColor: returned ? 'var(--bg-subtle)' : 'color-mix(in srgb, var(--primary) 12%, transparent)',
        color: returned ? 'var(--text-secondary)' : 'var(--primary)',
      }}
    >
      <Package size={12} strokeWidth={2.2} />
      {plural(n, 'device')}
    </span>
  );
}

interface AssetBoardProps {
  allocations: AssetAllocationRow[];
  assetTypes: { id: number; name: string }[];
  loading: boolean;
  /** Asset Desk: edit / delete one device. Left out = read-only. */
  onEdit?: (r: AssetAllocationRow) => void;
  onDelete?: (r: AssetAllocationRow) => void;
  /** Opens the device's photos. Left out = the count only. */
  onPhotos?: (r: AssetAllocationRow) => void;
  /** Asset Desk: allocate another asset to this employee. */
  onAllocateFor?: (employeeId: number) => void;
  /** Dashboard: where an employee's name links to (their profile's Assets tab). */
  employeeHref?: (employeeId: number) => string;
  emptyMessage: string;
  /** Workbook title for Export Excel, e.g. "Asset Desk" — the view name is added. */
  exportTitle: string;
}

export default function AssetBoard({ allocations, assetTypes, loading, onEdit, onDelete, onPhotos, onAllocateFor, employeeHref, emptyMessage, exportTitle }: AssetBoardProps) {
  const [view, setView] = useState<View>('people');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<number | ''>('');
  const [status, setStatus] = useState<Status>('active');
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set());
  const today = todayIso();

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allocations.filter((r) => {
      if (typeFilter && r.assetMasterId !== typeFilter) return false;
      if (status === 'active' && r.returnedDate) return false;
      if (status === 'returned' && !r.returnedDate) return false;
      if (!q) return true;
      return [r.employee.name, r.employee.empId, r.employee.department, r.assetTypeName, r.serialNumber, r.make, r.model, r.ipAddress]
        .some((v) => (v ?? '').toLowerCase().includes(q));
    });
  }, [allocations, search, typeFilter, status]);

  const holders = useMemo(() => groupByEmployee(rows), [rows]);

  const counts = useMemo(() => {
    const returned = allocations.filter((r) => r.returnedDate).length;
    return { active: allocations.length - returned, returned, all: allocations.length };
  }, [allocations]);

  const toggle = (id: number) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const employeeName = (e: AssetPerson) => {
    const cell = <PersonCell name={e.name} sub={personSub(e)} query={search} photo={null} />;
    return (
      <span className="flex min-w-0 items-center gap-2">
        {employeeHref ? (
          <Link href={employeeHref(e.id)} onClick={(ev) => ev.stopPropagation()} className="min-w-0 hover:underline">
            {cell}
          </Link>
        ) : (
          cell
        )}
        {!e.isActive && <ValueChip value="Inactive" color="var(--color-danger)" />}
      </span>
    );
  };

  const deviceColumns = (withEmployee: boolean): Column<AssetAllocationRow>[] => [
    ...(withEmployee
      ? [{ key: 'employee', label: 'Employee', sortValue: (r: AssetAllocationRow) => r.employee.name, render: (r: AssetAllocationRow) => employeeName(r.employee) }]
      : []),
    { key: 'assetTypeName', label: 'Asset Type', sortValue: (r) => r.assetTypeName, render: (r) => <ValueChip value={r.assetTypeName} query={search} /> },
    { key: 'serialNumber', label: 'Serial Number', render: (r) => r.serialNumber || dash },
    { key: 'makeModel', label: 'Make / Model', render: (r) => join([r.make, r.model], ' ') || dash },
    { key: 'ramRom', label: 'RAM / ROM', render: (r) => join([r.ram, r.rom], ' / ') || dash },
    { key: 'ipAddress', label: 'IP Address', render: (r) => r.ipAddress || dash },
    { key: 'allocatedDate', label: 'Issue Date', sortValue: (r) => r.allocatedDate, render: (r) => formatDate(r.allocatedDate) },
    {
      key: 'expectedReturnDate',
      label: 'Return By',
      sortValue: (r) => r.expectedReturnDate ?? '',
      render: (r) =>
        r.expectedReturnDate ? (
          <span style={isOverdue(r, today) ? { color: 'var(--color-danger)', fontWeight: 600 } : undefined}>
            {formatDate(r.expectedReturnDate)}
            {isOverdue(r, today) && ' · overdue'}
          </span>
        ) : (
          dash
        ),
    },
    {
      key: 'photos',
      label: 'Photos',
      render: (r) =>
        onPhotos && (r.photoCount > 0 || onEdit) ? (
          <button
            type="button"
            onClick={(ev) => {
              ev.stopPropagation();
              onPhotos(r);
            }}
            className="inline-flex items-center gap-1 text-sm font-medium"
            style={{ color: 'var(--primary)' }}
            title={r.photoCount > 0 ? 'View photos' : 'Add photos (optional)'}
          >
            <Camera size={14} />
            {r.photoCount > 0 ? r.photoCount : 'Add'}
          </button>
        ) : (
          r.photoCount || dash
        ),
    },
    {
      key: 'status',
      label: 'Status',
      sortValue: (r) => (r.returnedDate ? 1 : 0),
      render: (r) =>
        r.returnedDate ? `Returned ${formatDate(r.returnedDate)}` : <span style={{ color: 'var(--primary)' }}>Allocated</span>,
    },
  ];

  const holderColumns: Column<AssetHolder>[] = [
    { key: 'employee', label: 'Employee', sortValue: (h) => h.employee.name, render: (h) => employeeName(h.employee) },
    {
      key: 'count',
      label: status === 'returned' ? 'Returned' : status === 'all' ? 'Devices (ever)' : 'Devices',
      sortValue: (h) => h.items.length,
      render: (h) => <DeviceCount n={h.items.length} returned={status === 'returned'} />,
    },
    {
      key: 'types',
      label: 'Assets',
      render: (h) => (
        <span className="flex flex-wrap gap-1">
          {h.types.map((t) => (
            <ValueChip key={t.name} value={t.count > 1 ? `${t.name} ×${t.count}` : t.name} color={chipColor(t.name)} />
          ))}
        </span>
      ),
    },
    { key: 'department', label: 'Department', sortValue: (h) => h.employee.department ?? '', render: (h) => h.employee.department || dash },
    { key: 'latest', label: 'Last Issued', sortValue: (h) => h.latest, render: (h) => formatDate(h.latest) },
    {
      key: 'expand',
      label: '',
      render: (h) => (
        <span className="inline-flex items-center gap-1 text-xs font-medium" style={{ color: 'var(--primary)' }}>
          {expanded.has(h.employee.id) ? 'Hide' : 'Devices'}
          <ChevronDown size={14} className={`transition-transform ${expanded.has(h.employee.id) ? 'rotate-180' : ''}`} aria-hidden />
        </span>
      ),
    },
  ];

  // Export Excel: the view on screen, with the same filters and search.
  const day = (d: string | null) => (d ? d.slice(0, 10) : '');
  const empCode = (e: AssetPerson) => (e.empId && e.empId !== '-' ? e.empId : '');
  const exportTable = (): readonly [string[], Cell[][]] =>
    view === 'people'
      ? [
          ['Emp ID', 'Employee', 'Department', 'Designation', 'Employee Status', status === 'returned' ? 'Returned Devices' : 'Devices', 'Assets', 'Last Issued'],
          holders.map((h) => [
            empCode(h.employee),
            h.employee.name,
            h.employee.department ?? '',
            h.employee.designation ?? '',
            h.employee.isActive ? 'Active' : 'Inactive',
            h.items.length,
            h.types.map((t) => (t.count > 1 ? `${t.name} ×${t.count}` : t.name)).join(', '),
            day(h.latest),
          ]),
        ]
      : [
          ['Emp ID', 'Employee', 'Department', 'Asset Type', 'Serial Number', 'Make', 'Model', 'RAM', 'ROM', 'OS', 'IP Address', 'Asset Value', 'Issue Date', 'Return By', 'Returned On', 'Status', 'Photos', 'Notes'],
          rows.map((r) => [
            empCode(r.employee),
            r.employee.name,
            r.employee.department ?? '',
            r.assetTypeName,
            r.serialNumber ?? '',
            r.make ?? '',
            r.model ?? '',
            r.ram ?? '',
            r.rom ?? '',
            r.os ?? '',
            r.ipAddress ?? '',
            r.assetValue ?? '',
            day(r.allocatedDate),
            day(r.expectedReturnDate),
            day(r.returnedDate),
            r.returnedDate ? 'Returned' : isOverdue(r, today) ? 'Allocated · return overdue' : 'Allocated',
            r.photoCount,
            r.notes ?? '',
          ]),
        ];
  const exportFilters: ActiveFilter[] = [
    { label: 'Status', value: status === 'active' ? 'Allocated' : status === 'returned' ? 'Returned' : 'All' },
    ...(typeFilter ? [{ label: 'Asset type', value: assetTypes.find((t) => t.id === typeFilter)?.name ?? '' }] : []),
    ...(search.trim() ? [{ label: 'Search', value: search.trim() }] : []),
  ];

  const filters = (
    <>
      <StatusPillTabs<View>
        items={[
          { value: 'people', label: 'By Employee', count: holders.length },
          { value: 'assets', label: 'All Assets', count: rows.length },
        ]}
        value={view}
        onChange={setView}
        idPrefix="asset-view"
      />
      <div className="w-44">
        <SearchableSelect
          value={status}
          options={[
            { value: 'active', label: `Allocated (${counts.active})` },
            { value: 'returned', label: `Returned (${counts.returned})` },
            { value: 'all', label: `All (${counts.all})` },
          ]}
          onChange={(v) => setStatus((v || 'active') as Status)}
        />
      </div>
      <div className="w-48">
        <SearchableSelect
          value={typeFilter}
          options={[{ value: '', label: 'All asset types' }, ...assetTypes.map((m) => ({ value: m.id, label: m.name }))]}
          onChange={(v) => setTypeFilter(v === '' ? '' : Number(v))}
          placeholder="All asset types"
        />
      </div>
      <ExportExcelButton
        source={exportTable}
        title={`${exportTitle} — ${view === 'people' ? 'By Employee' : 'All Assets'}`}
        filters={exportFilters}
        variant="secondary"
        disabled={loading || rows.length === 0}
      />
    </>
  );

  const noMatch = allocations.length === 0 ? emptyMessage : 'Nothing matches these filters.';

  return view === 'people' ? (
    <DataTable<AssetHolder>
      columns={holderColumns}
      data={holders}
      loading={loading}
      rowKey={(h) => h.employee.id}
      onRowClick={(h) => toggle(h.employee.id)}
      renderExpandedRow={(h) =>
        expanded.has(h.employee.id) ? (
          <DataTable<AssetAllocationRow>
            columns={deviceColumns(false)}
            data={h.items}
            onEdit={onEdit}
            onDelete={onDelete}
            emptyMessage="No devices."
          />
        ) : null
      }
      renderRowActions={
        onAllocateFor
          ? (h) => (
              <RowAction label={`Allocate another asset to ${h.employee.name}`} onClick={() => onAllocateFor(h.employee.id)}>
                <PackagePlus size={15} strokeWidth={2} />
              </RowAction>
            )
          : undefined
      }
      searchValue={search}
      onSearchChange={setSearch}
      searchPlaceholder="Search employee, asset, serial, IP…"
      filters={filters}
      emptyMessage={noMatch}
      variant="card"
    />
  ) : (
    <DataTable<AssetAllocationRow>
      columns={deviceColumns(true)}
      data={rows}
      loading={loading}
      searchValue={search}
      onSearchChange={setSearch}
      searchPlaceholder="Search employee, asset, serial, IP…"
      filters={filters}
      onEdit={onEdit}
      onDelete={onDelete}
      emptyMessage={noMatch}
      variant="card"
    />
  );
}
