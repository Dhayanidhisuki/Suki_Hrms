'use client';

import { useState, useEffect, useCallback } from 'react';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { Button, DataTable, EmptyState, PageHeader, SearchableSelect, SectionCard, Spinner, StatusBadge, useToast, type BadgeTone, type Column } from '@/components/ui';

interface OTRecord {
  id: number;
  date: string;
  hoursWorked: number;
  otHours: number;
  otType: string; // REGULAR, HOLIDAY, WEEKEND
  status: string; // APPROVED, PENDING, REJECTED
  rate: number;
  amount: string;
  remarks: string | null;
}

const STATUS_TONE: Record<string, BadgeTone> = {
  APPROVED: 'success',
  PENDING: 'warning',
  REJECTED: 'danger',
};

const MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => i + 1).map((m) => ({
  value: m,
  label: new Date(2000, m - 1, 1).toLocaleString('default', { month: 'long' }),
}));

const YEAR_OPTIONS = Array.from({ length: 5 }, (_, i) => {
  const y = new Date().getFullYear() - 2 + i;
  return { value: y, label: String(y) };
});

function monthLabel(year: number, month: number) {
  return `${new Date(2000, month - 1, 1).toLocaleString('default', { month: 'long' })} ${year}`;
}

const OT_TYPE_LABEL: Record<string, string> = { REGULAR: 'Regular OT', HOLIDAY: 'Holiday OT', WEEKEND: 'Weekend OT' };
const OT_STATUS_LABEL: Record<string, string> = { APPROVED: 'Approved', PENDING: 'Pending', REJECTED: 'Rejected' };
// The month/year pickers already scope the list, so only type and status are added.
const OT_FILTER_DEFS: FilterDef<OTRecord>[] = [
  { key: 'otType', label: 'OT Types', get: (r) => r.otType, format: (v) => OT_TYPE_LABEL[v] ?? v },
  { key: 'status', label: 'Statuses', get: (r) => r.status, format: (v) => OT_STATUS_LABEL[v] ?? v },
];

export default function OTSlipPage() {
  const [records, setRecords] = useState<OTRecord[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [selectedRecord, setSelectedRecord] = useState<OTRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [year, setYear] = useState(new Date().getFullYear());
  const toast = useToast();

  const fetchOTRecords = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/workforce/my-ot-slips?month=${month}&year=${year}`);
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Failed to load OT slips');
      }
      const json = await res.json();
      setRecords(json.data ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load OT slips');
      setRecords([]);
    } finally {
      setLoading(false);
    }
  }, [month, year, toast]);

  useEffect(() => {
    void fetchOTRecords();
  }, [fetchOTRecords]);

  useEffect(() => {
    if (selectedId && records.length > 0) {
      const record = records.find(r => r.id === selectedId);
      setSelectedRecord(record ?? null);
    }
  }, [selectedId, records]);

  const f = useTableFilters(records, OT_FILTER_DEFS);

  const getOTTypeLabel = (type: string) => {
    switch (type) {
      case 'REGULAR':
        return 'Regular OT';
      case 'HOLIDAY':
        return 'Holiday OT';
      case 'WEEKEND':
        return 'Weekend OT';
      default:
        return type;
    }
  };

  if (selectedId && selectedRecord) {
    return (
      <div className="space-y-4">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setSelectedId(null)}
          style={{ color: 'var(--primary)' }}
        >
          ← Back to OT Slips
        </Button>

        <SectionCard title="OT Slip Details">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <div>
              <div className="text-xs uppercase" style={{ color: 'var(--text-muted)' }}>
                Date
              </div>
              <div className="mt-1 font-semibold" style={{ color: 'var(--text-primary)' }}>
                {new Date(selectedRecord.date).toLocaleDateString('en-IN')}
              </div>
            </div>
            <div>
              <div className="text-xs uppercase" style={{ color: 'var(--text-muted)' }}>
                OT Type
              </div>
              <div className="mt-1 font-semibold" style={{ color: 'var(--text-primary)' }}>
                {getOTTypeLabel(selectedRecord.otType)}
              </div>
            </div>
            <div>
              <div className="text-xs uppercase" style={{ color: 'var(--text-muted)' }}>
                Status
              </div>
              <div className="mt-1">
                <StatusBadge tone={STATUS_TONE[selectedRecord.status] ?? 'neutral'}>
                  {selectedRecord.status}
                </StatusBadge>
              </div>
            </div>
            <div>
              <div className="text-xs uppercase" style={{ color: 'var(--text-muted)' }}>
                Hours Worked
              </div>
              <div className="mt-1 font-semibold" style={{ color: 'var(--text-primary)' }}>
                {selectedRecord.hoursWorked}h
              </div>
            </div>
            <div>
              <div className="text-xs uppercase" style={{ color: 'var(--text-muted)' }}>
                OT Hours
              </div>
              <div className="mt-1 font-semibold" style={{ color: 'var(--primary)' }}>
                {selectedRecord.otHours}h
              </div>
            </div>
            <div>
              <div className="text-xs uppercase" style={{ color: 'var(--text-muted)' }}>
                Amount
              </div>
              <div className="mt-1 font-semibold" style={{ color: 'var(--text-primary)' }}>
                ₹{selectedRecord.amount}
              </div>
            </div>
          </div>

          {selectedRecord.remarks && (
            <div className="mt-4 rounded-lg p-3" style={{ backgroundColor: 'var(--bg-subtle)' }}>
              <div className="text-xs uppercase" style={{ color: 'var(--text-muted)' }}>
                Remarks
              </div>
              <div className="mt-1" style={{ color: 'var(--text-primary)' }}>
                {selectedRecord.remarks}
              </div>
            </div>
          )}
        </SectionCard>
      </div>
    );
  }

  const columns: Column<OTRecord>[] = [
    {
      key: 'date',
      label: 'Date',
      render: (r) => new Date(r.date).toLocaleDateString('en-IN'),
    },
    { key: 'otType', label: 'Type', render: (r) => getOTTypeLabel(r.otType) },
    { key: 'otHours', label: 'Hours', numeric: true, render: (r) => `${r.otHours}h` },
    { key: 'amount', label: 'Amount', numeric: true, render: (r) => `₹${r.amount}` },
    {
      key: 'status',
      label: 'Status',
      render: (r) => <StatusBadge tone={STATUS_TONE[r.status] ?? 'neutral'}>{r.status}</StatusBadge>,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Self Service"
        title="My OT Slips"
        description="Overtime slips and their approval status for the selected month."
        actions={
          <>
            <div className="w-40">
              <SearchableSelect
                value={month}
                options={MONTH_OPTIONS}
                onChange={(v) => {
                  if (v !== '') setMonth(Number(v));
                }}
                placeholder="Month"
              />
            </div>
            <div className="w-28">
              <SearchableSelect
                value={year}
                options={YEAR_OPTIONS}
                onChange={(v) => {
                  if (v !== '') setYear(Number(v));
                }}
                placeholder="Year"
              />
            </div>
          </>
        }
      />

      {loading ? (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      ) : records.length === 0 ? (
        <SectionCard>
          <EmptyState title={`No OT records for ${monthLabel(year, month)}.`} />
        </SectionCard>
      ) : (
        <div>
          <div className="mb-3 flex flex-wrap items-center gap-2">{f.controls}</div>
          <DataTable
            variant="card"
            columns={columns}
            data={f.filtered}
            emptyMessage="No OT records."
            renderRowActions={(row) => (
              <Button size="xs" variant="secondary" onClick={() => setSelectedId(row.id)}>
                View
              </Button>
            )}
          />
        </div>
      )}
    </div>
  );
}
