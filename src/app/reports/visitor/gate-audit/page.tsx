'use client';

/**
 * Gate audit + security reports (BRD §7): every gate action on passes and
 * GNRs, the QR scan log (incl. denied scans), gate-wise movement register,
 * security-user activity, the request lifecycle report, and duplicate-DC
 * verification — one page, tabbed.
 */

import { useCallback, useEffect, useState } from 'react';
import { DataTable, SearchableSelect, StatusPillTabs, useToast, type Column, type Pagination } from '@/components/ui';
import { useTableFilters, monthKey, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';
import { usePersistedState } from '@/hooks/usePersistedState';
import { usePageSize } from '@/hooks/usePageSize';

interface AuditRow {
  id: number; entity: string; entityId: number; action: string;
  actorUserId: number | null; detail: string | null; createdAt: string;
}
interface ScanRow {
  id: number; visitorGatePassId: number | null; result: string;
  reason: string | null; gateLocation: string | null; scannedBy: number | null; createdAt: string;
}
interface GateRow { id?: string; gate: string; visitorIn: number; visitorOut: number; gnrIn: number }
interface UserRow { id?: number; userId: number; actor: string; actions: number }
interface LifecycleRow {
  id: number; gatePassNo: string; visitorName: string; status: string; isWalkIn: boolean;
  createdAt: string; approvedAt: string | null; rejectionReason: string | null; host: string;
}
interface DupDcRow { id: number; gnrNo: string; dcNo: string; movementType: string; status: string; counterpartyName: string | null; createdAt: string }

type Tab = 'audit' | 'scans' | 'denied' | 'gate' | 'users' | 'lifecycle' | 'dupdc';

// Dropdowns only on the two tabs whose rows are all loaded at once. Actions and
// QR scans are server-paged (50 per page), so a client dropdown would cover one
// page only — those keep their server-side entity / result tabs.
const LIFECYCLE_DEFS: FilterDef<LifecycleRow>[] = [
  { key: 'month', label: 'Months', get: (r) => monthKey(r.createdAt), format: formatMonthKey, sort: 'desc' },
  { key: 'outcome', label: 'Outcomes', get: (r) => r.status, format: (v) => v.replace(/_/g, ' ') },
  {
    key: 'visit',
    label: 'Visit Types',
    options: [
      { value: 'walkin', label: 'Walk-in', test: (r) => r.isWalkIn },
      { value: 'preapproved', label: 'Pre-approved', test: (r) => !r.isWalkIn },
    ],
  },
  { key: 'host', label: 'Hosts', get: (r) => r.host },
];

const DUP_DC_DEFS: FilterDef<DupDcRow>[] = [
  { key: 'movement', label: 'Movements', get: (r) => r.movementType },
  { key: 'status', label: 'Statuses', get: (r) => r.status },
  { key: 'counterparty', label: 'Counterparties', get: (r) => r.counterpartyName },
];

const fmt = (d: string | null) => (d ? new Date(d).toLocaleString('en-IN') : '—');

export default function GateAuditPage() {
  const toast = useToast();
  const [tab, setTab] = usePersistedState<Tab>('tab', 'audit');
  const [entity, setEntity] = useState('');
  const [action, setAction] = useState('');
  const [actionOptions, setActionOptions] = useState<string[]>([]);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [scans, setScans] = useState<ScanRow[]>([]);
  const [gates, setGates] = useState<GateRow[]>([]);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [lifecycle, setLifecycle] = useState<LifecycleRow[]>([]);
  const [dupDc, setDupDc] = useState<DupDcRow[]>([]);
  const [loading, setLoading] = useState(true);
  // Separate rows-per-page choices for the Actions table and the (shared) QR / Denied scans table.
  const auditPager = usePageSize(50, 'audit');
  const scanPager = usePageSize(50, 'scans');
  const listLimit = tab === 'audit' ? auditPager.limit : scanPager.limit;
  const [pagination, setPagination] = useState<Pagination>({ page: 1, limit: listLimit, total: 0, totalPages: 0 });

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      if (tab === 'audit' || tab === 'scans' || tab === 'denied') {
        const params = new URLSearchParams({ page: String(pagination.page), limit: String(listLimit) });
        if (tab !== 'audit') {
          params.set('scans', '1');
          if (tab === 'denied') params.set('result', 'DENIED');
        } else {
          if (entity) params.set('entity', entity);
          if (action) params.set('action', action);
        }
        const res = await fetch(`/api/visitor/audit?${params}`);
        if (!res.ok) throw new Error('Failed to fetch');
        const json = await res.json();
        if (tab === 'audit') {
          setAudit(json.data);
          setActionOptions(json.filterOptions?.actions ?? []);
        } else {
          setScans(json.data);
        }
        setPagination(json.pagination);
      } else {
        const reportType = { gate: 'gate-register', users: 'user-activity', lifecycle: 'lifecycle', dupdc: 'duplicate-dc' }[tab];
        const res = await fetch(`/api/visitor/reports?type=${reportType}`);
        if (!res.ok) throw new Error('Failed to fetch');
        const json = await res.json();
        if (tab === 'gate') setGates(json.data);
        if (tab === 'users') setUsers(json.data);
        if (tab === 'lifecycle') setLifecycle(json.data);
        if (tab === 'dupdc') setDupDc(json.data);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [tab, entity, action, pagination.page, listLimit, toast]);

  // Same fetch-in-effect shape every list screen in this app uses.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { fetchData(); }, [fetchData]);

  const lifecycleFilters = useTableFilters(lifecycle, LIFECYCLE_DEFS);
  const dupDcFilters = useTableFilters(dupDc, DUP_DC_DEFS);

  const auditColumns: Column<AuditRow>[] = [
    { key: 'createdAt', label: 'When', render: (r) => fmt(r.createdAt) },
    { key: 'entity', label: 'Entity', render: (r) => `${r.entity} #${r.entityId}` },
    { key: 'action', label: 'Action' },
    { key: 'actorUserId', label: 'By', render: (r) => (r.actorUserId ? `User #${r.actorUserId}` : 'System') },
    { key: 'detail', label: 'Detail', render: (r) => r.detail ?? '—' },
  ];

  const scanColumns: Column<ScanRow>[] = [
    { key: 'createdAt', label: 'When', render: (r) => fmt(r.createdAt) },
    {
      key: 'result', label: 'Result',
      render: (r) => (
        <span className="rounded-full px-2 py-0.5 text-xs font-medium" style={{ backgroundColor: r.result === 'SUCCESS' ? 'var(--color-success-bg)' : 'var(--color-danger-bg, rgba(220,38,38,.12))', color: r.result === 'SUCCESS' ? 'var(--color-success)' : 'var(--color-danger)' }}>
          {r.result}
        </span>
      ),
    },
    { key: 'visitorGatePassId', label: 'Pass', render: (r) => (r.visitorGatePassId ? `#${r.visitorGatePassId}` : '—') },
    { key: 'reason', label: 'Reason', render: (r) => r.reason ?? '—' },
    { key: 'gateLocation', label: 'Gate', render: (r) => r.gateLocation ?? '—' },
    { key: 'scannedBy', label: 'By', render: (r) => (r.scannedBy ? `User #${r.scannedBy}` : '—') },
  ];

  const gateColumns: Column<GateRow>[] = [
    { key: 'gate', label: 'Gate' },
    { key: 'visitorIn', label: 'Visitor Inward' },
    { key: 'visitorOut', label: 'Visitor Outward' },
    { key: 'gnrIn', label: 'Material Inward' },
  ];

  const userColumns: Column<UserRow>[] = [
    { key: 'actor', label: 'Security User' },
    { key: 'actions', label: 'Gate Actions (30d)' },
  ];

  const lifecycleColumns: Column<LifecycleRow>[] = [
    { key: 'createdAt', label: 'Requested', render: (r) => fmt(r.createdAt) },
    { key: 'gatePassNo', label: 'Pass No' },
    { key: 'visitorName', label: 'Visitor' },
    { key: 'host', label: 'Host' },
    { key: 'status', label: 'Outcome', render: (r) => r.status.replace(/_/g, ' ') + (r.isWalkIn ? ' (walk-in)' : '') },
    { key: 'approvedAt', label: 'Decided At', render: (r) => fmt(r.approvedAt) },
    { key: 'rejectionReason', label: 'Reason', render: (r) => r.rejectionReason ?? '—' },
  ];

  const dupDcColumns: Column<DupDcRow>[] = [
    { key: 'dcNo', label: 'DC No' },
    { key: 'gnrNo', label: 'GNR' },
    { key: 'movementType', label: 'Movement' },
    { key: 'status', label: 'Status' },
    { key: 'counterpartyName', label: 'Counterparty', render: (r) => r.counterpartyName ?? '—' },
    { key: 'createdAt', label: 'Created', render: (r) => fmt(r.createdAt) },
  ];

  const scanTable = (
    <DataTable<ScanRow>
      variant="card"
      columns={scanColumns}
      data={scans}
      loading={loading}
      pagination={pagination}
      onPageChange={(p) => setPagination((pg) => ({ ...pg, page: p }))}
      pageSize={scanPager.pageSize}
      onPageSizeChange={(n) => { scanPager.setPageSize(n); setPagination((pg) => ({ ...pg, page: 1 })); }}
      emptyMessage="No QR scans recorded yet."
    />
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold" style={{ color: 'var(--text-primary)' }}>Gate Audit &amp; Reports</h1>
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            Every visitor/GNR action and QR scan — with actor and timestamp — plus the security reports.
          </p>
        </div>
        <StatusPillTabs
          items={[
            { value: 'audit', label: 'Actions' },
            { value: 'scans', label: 'QR Scans' },
            { value: 'denied', label: 'Denied Scans' },
            { value: 'gate', label: 'Gate Register' },
            { value: 'users', label: 'User Activity' },
            { value: 'lifecycle', label: 'Lifecycle' },
            { value: 'dupdc', label: 'Duplicate DC' },
          ]}
          value={tab}
          onChange={(v) => { setTab(v as Tab); setPagination((p) => ({ ...p, page: 1 })); }}
          idPrefix="gate-audit-tab"
        />
      </div>

      {tab === 'audit' && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <StatusPillTabs
            items={[
              { value: '', label: 'All' },
              { value: 'VISITOR', label: 'Visitor Passes' },
              { value: 'GNR', label: 'GNR' },
              { value: 'REPORT', label: 'Reports' },
            ]}
            value={entity}
            onChange={(v) => { setEntity(v); setPagination((p) => ({ ...p, page: 1 })); }}
            idPrefix="gate-audit-entity"
          />
          <div className="min-w-[160px]">
            <SearchableSelect
              value={action}
              options={actionOptions.map((a) => ({ label: a, value: a }))}
              placeholder="All Actions"
              onChange={(v) => { setAction(String(v)); setPagination((p) => ({ ...p, page: 1 })); }}
            />
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <DataTable<AuditRow>
          variant="card"
          columns={auditColumns}
          data={audit}
          loading={loading}
          pagination={pagination}
          onPageChange={(p) => setPagination((pg) => ({ ...pg, page: p }))}
          pageSize={auditPager.pageSize}
          onPageSizeChange={(n) => { auditPager.setPageSize(n); setPagination((pg) => ({ ...pg, page: 1 })); }}
          emptyMessage="No gate actions recorded yet."
        />
      )}
      {(tab === 'scans' || tab === 'denied') && scanTable}
      {tab === 'gate' && (
        <DataTable<GateRow> variant="card" columns={gateColumns} data={gates} loading={loading} rowKey={(r) => r.gate} emptyMessage="No gate movements in range." />
      )}
      {tab === 'users' && (
        <DataTable<UserRow> variant="card" columns={userColumns} data={users} loading={loading} rowKey={(r) => r.userId} emptyMessage="No gate activity in range." />
      )}
      {tab === 'lifecycle' && (
        <DataTable<LifecycleRow> variant="card" columns={lifecycleColumns} data={lifecycleFilters.filtered} filters={lifecycleFilters.controls} loading={loading} emptyMessage="No requests in range." />
      )}
      {tab === 'dupdc' && (
        <DataTable<DupDcRow> variant="card" columns={dupDcColumns} data={dupDcFilters.filtered} filters={dupDcFilters.controls} loading={loading} emptyMessage="No duplicate DC numbers — the integrity check is clean." />
      )}
    </div>
  );
}
