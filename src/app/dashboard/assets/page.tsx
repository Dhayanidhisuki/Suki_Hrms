/**
 * Dashboard → Asset Overview (admin): every company asset with an employee —
 * the KPI cards, devices by asset type and by department, who holds the
 * most, and the full list By Employee (how many devices each person holds,
 * expanding to each device) or All Assets. Read-only: a name opens that
 * employee's Assets tab, where HR changes an allocation; asset managers work
 * from ESS → Asset Desk. Reads /api/employees/asset-overview.
 */

'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { EmptyState, PageHeader, ReportChartCard, useToast } from '@/components/ui';
import { ReportDonutCard } from '@/components/ui/ReportBreakdown';
import { ReportRankedList } from '@/components/ui/ReportRanked';
import AssetBoard, { AssetKpiRow } from '@/components/assets/AssetBoard';
import AssetPhotosDialog from '@/components/employees/AssetPhotosDialog';
import { groupByEmployee, type AssetAllocationRow, type AssetBook } from '@/lib/assetBook';

const TOP_HOLDERS = 8;

function countBy(rows: AssetAllocationRow[], key: (r: AssetAllocationRow) => string) {
  const m = new Map<string, number>();
  for (const r of rows) m.set(key(r), (m.get(key(r)) ?? 0) + 1);
  return [...m].map(([name, value]) => ({ name, value }));
}

export default function AssetOverviewPage() {
  const toast = useToast();
  const [book, setBook] = useState<AssetBook | null>(null);
  const [denied, setDenied] = useState<string | null>(null);
  const [photoFor, setPhotoFor] = useState<AssetAllocationRow | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch('/api/employees/asset-overview');
        const json = await res.json().catch(() => ({}));
        if (!alive) return;
        if (res.status === 401 || res.status === 403) {
          setDenied(json.error ?? 'You do not have access to employee assets.');
          return;
        }
        if (!res.ok) throw new Error(json.error ?? 'Could not load assets');
        setBook(json as AssetBook);
      } catch (err) {
        if (alive) {
          toast.error(err instanceof Error ? err.message : 'Could not load assets');
          setBook({ allocations: [], assetTypes: [], employees: [] });
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [toast]);

  const allocations = useMemo(() => book?.allocations ?? [], [book]);
  const held = useMemo(() => allocations.filter((r) => !r.returnedDate), [allocations]);
  const byType = useMemo(() => countBy(held, (r) => r.assetTypeName), [held]);
  const byDept = useMemo(() => countBy(held, (r) => r.employee.department ?? 'No department').map((d) => ({ label: d.name, count: d.value })), [held]);
  const topHolders = useMemo(
    () => groupByEmployee(held).slice(0, TOP_HOLDERS).map((h) => ({ label: h.employee.name, count: h.items.length })),
    [held]
  );
  const assetTypes = useMemo(() => (book?.assetTypes ?? []).map((m) => ({ id: m.id, name: m.name })), [book]);

  if (denied) {
    return (
      <div className="space-y-4">
        <PageHeader title="Asset Overview" />
        <EmptyState title="Not available" description={denied} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Asset Overview"
        description="Company assets with employees — who holds how many devices, of which type, in which department."
        actions={
          <Link href="/masters/asset-masters" className="text-sm font-medium hover:underline" style={{ color: 'var(--primary)' }}>
            Asset Masters &amp; managers →
          </Link>
        }
      />

      <AssetKpiRow allocations={allocations} activeEmployees={book?.employees.length ?? 0} />

      {held.length > 0 && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <ReportDonutCard title="Devices by asset type" subtitle="Allocated now" data={byType} centerSubtext="devices" height={200} className="mb-0" />
          <ReportChartCard title="Devices by department" subtitle="Allocated now" height={236} className="mb-0">
            <ReportRankedList data={byDept} labelKey="label" unit="device" />
          </ReportChartCard>
          <ReportChartCard title="Most devices held" subtitle={`Top ${Math.min(TOP_HOLDERS, topHolders.length)} employees`} height={236} className="mb-0">
            <ReportRankedList data={topHolders} labelKey="label" unit="device" />
          </ReportChartCard>
        </div>
      )}

      <AssetBoard
        allocations={allocations}
        assetTypes={assetTypes}
        loading={book === null}
        onPhotos={(r) => setPhotoFor(r)}
        employeeHref={(id) => `/employees/${id}?tab=assets`}
        exportTitle="Asset Overview"
        emptyMessage="No assets allocated yet. Allocate from Masters → Asset Masters or an employee's Assets tab."
      />

      <AssetPhotosDialog
        key={photoFor?.id ?? 'closed'}
        employeeId={photoFor?.employeeId ?? 0}
        asset={photoFor ? { id: photoFor.id, label: `${photoFor.assetTypeName} — ${photoFor.employee.name}` } : null}
        readOnly
        onClose={() => setPhotoFor(null)}
        onChanged={() => undefined}
      />
    </div>
  );
}
