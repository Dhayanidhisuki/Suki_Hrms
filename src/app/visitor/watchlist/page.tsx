'use client';

/**
 * Visitor Watchlist (BRD §3): entries matching a request's mobile or ID proof
 * block the request at create time and flag a matching QR scan at the gate.
 */

import { useCallback, useEffect, useState } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { DataTable, FormModal, ConfirmDialog, StatusPillTabs, useToast, type Column, type FieldDef } from '@/components/ui';

interface WatchEntry {
  id: number;
  visitorName: string | null;
  mobileNo: string | null;
  identityProofNumber: string | null;
  reason: string;
  isActive: boolean;
  createdAt: string;
}

const fields: FieldDef[] = [
  { name: 'visitorName', label: 'Visitor Name', type: 'text', placeholder: 'Optional — matched exactly when given' },
  { name: 'mobileNo', label: 'Mobile Number', type: 'text', placeholder: '10 digits — strongest match' },
  { name: 'identityProofNumber', label: 'ID Proof Number', type: 'text', placeholder: 'Optional' },
  { name: 'reason', label: 'Reason', type: 'textarea', required: true, placeholder: 'Why is this visitor watchlisted?' },
  { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
];

export default function VisitorWatchlistPage() {
  const toast = useToast();
  const [records, setRecords] = useState<WatchEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = usePersistedState<'' | 'active' | 'inactive'>('status', '');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/visitor/watchlist${status ? `?status=${status}` : ''}`);
      if (!res.ok) throw new Error('Failed to fetch');
      const json = await res.json();
      setRecords(json.data);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [status, toast]);

  // Same fetch-in-effect shape every list screen in this app uses.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { fetchData(); }, [fetchData]);

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const res = await fetch(editingId ? `/api/visitor/watchlist/${editingId}` : '/api/visitor/watchlist', {
      method: editingId ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(values),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Save failed');
    }
    fetchData();
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    const res = await fetch(`/api/visitor/watchlist/${deleteId}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json();
      toast.error(err.error ?? 'Delete failed');
      return;
    }
    setDeleteId(null);
    fetchData();
  };

  const columns: Column<WatchEntry>[] = [
    { key: 'visitorName', label: 'Visitor Name', render: (r) => r.visitorName ?? '—' },
    { key: 'mobileNo', label: 'Mobile', render: (r) => r.mobileNo ?? '—' },
    { key: 'identityProofNumber', label: 'ID Proof', render: (r) => r.identityProofNumber ?? '—' },
    { key: 'reason', label: 'Reason' },
    {
      key: 'isActive', label: 'Status',
      render: (r) => (
        <span className="rounded-full px-2 py-0.5 text-xs font-medium" style={{ backgroundColor: r.isActive ? 'var(--color-success-bg)' : 'var(--bg-subtle)', color: r.isActive ? 'var(--color-success)' : 'var(--text-muted)' }}>
          {r.isActive ? 'Active' : 'Inactive'}
        </span>
      ),
    },
    { key: 'createdAt', label: 'Added', render: (r) => new Date(r.createdAt).toLocaleDateString('en-IN') },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-xl font-semibold" style={{ color: 'var(--text-primary)' }}>Visitor Watchlist</h1>
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            Active entries block visitor requests and flag QR scans at the gate.
          </p>
        </div>
        <button
          onClick={() => { setEditingId(null); setInitialValues({ isActive: true }); setModalOpen(true); }}
          className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white transition hover:opacity-90"
          style={{ backgroundColor: 'var(--primary)' }}
        >
          + Add Entry
        </button>
      </div>

      <StatusPillTabs
        items={[
          { value: '', label: 'All' },
          { value: 'active', label: 'Active', tone: 'success' },
          { value: 'inactive', label: 'Inactive', tone: 'neutral' },
        ]}
        value={status}
        onChange={setStatus}
        idPrefix="watchlist-status"
      />

      <DataTable
        variant="card"
        columns={columns}
        data={records}
        loading={loading}
        emptyMessage="No watchlist entries."
        renderRowActions={(row) => (
          <span className="inline-flex items-center gap-1">
            <button
              onClick={() => {
                setEditingId(row.id);
                setInitialValues({ visitorName: row.visitorName ?? '', mobileNo: row.mobileNo ?? '', identityProofNumber: row.identityProofNumber ?? '', reason: row.reason, isActive: row.isActive });
                setModalOpen(true);
              }}
              className="rounded-md px-2 py-1 text-xs font-medium"
              style={{ color: 'var(--text-muted)' }}
            >
              Edit
            </button>
            <button onClick={() => setDeleteId(row.id)} className="rounded-md px-2 py-1 text-xs font-medium" style={{ color: 'var(--color-danger)' }}>
              Delete
            </button>
          </span>
        )}
      />

      <FormModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        fields={fields}
        initialValues={initialValues}
        title={editingId ? 'Edit Watchlist Entry' : 'Add Watchlist Entry'}
        submitLabel={editingId ? 'Update' : 'Add'}
      />

      <ConfirmDialog
        title="Delete Watchlist Entry"
        message="Are you sure you want to remove this entry? Matching visitors will no longer be blocked."
        confirmLabel="Delete"
        isOpen={deleteId !== null}
        onConfirm={handleDelete}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}
