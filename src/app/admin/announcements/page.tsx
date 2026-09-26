/**
 * Administration — Announcements & Circulars authoring.
 *
 * Drafts are editable; published items are frozen and can only be archived,
 * because staff have already been told what they said. The read count next to
 * a published item is what makes a policy circular auditable.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  Button,
  ConfirmDialog,
  DataTable,
  PageHeader,
  SearchableSelect,
  SectionCard,
  StatusBadge,
  useToast,
  type BadgeTone,
  type Column,
} from '@/components/ui';

interface Announcement {
  id: number;
  title: string;
  body: string;
  category: string;
  priority: string;
  status: string;
  publishedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  readCount: number;
}

const CATEGORIES = ['GENERAL', 'POLICY', 'CIRCULAR'] as const;
const PRIORITIES = ['NORMAL', 'IMPORTANT'] as const;

const STATUS_TONE: Record<string, BadgeTone> = {
  DRAFT: 'neutral',
  PUBLISHED: 'success',
  ARCHIVED: 'danger',
};

const EMPTY_FORM = { title: '', body: '', category: 'GENERAL', priority: 'NORMAL', expiresAt: '' };

function fullDate(iso: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

interface PendingConfirm {
  title: string;
  message: string;
  confirmLabel: string;
  run: () => void;
}

export default function AdminAnnouncementsPage() {
  const toast = useToast();
  const [items, setItems] = useState<Announcement[]>([]);
  const [audienceSize, setAudienceSize] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [confirm, setConfirm] = useState<PendingConfirm | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/platform/announcement');
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Failed to load announcements');
      }
      const json = await res.json();
      setItems(json.data ?? []);
      setAudienceSize(json.audienceSize ?? 0);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load announcements');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const resetForm = () => {
    setForm({ ...EMPTY_FORM });
    setEditingId(null);
    setShowForm(false);
  };

  const save = async () => {
    setBusy(true);
    try {
      const payload = {
        title: form.title,
        body: form.body,
        category: form.category,
        priority: form.priority,
        // A blank date field means "no expiry", which the API models as null.
        expiresAt: form.expiresAt ? new Date(form.expiresAt).toISOString() : null,
      };
      const res = await fetch(
        editingId ? `/api/platform/announcement/${editingId}` : '/api/platform/announcement',
        {
          method: editingId ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      );
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Save failed');
      }
      resetForm();
      await fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const doPublish = async (a: Announcement) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/platform/announcement/${a.id}/publish`, { method: 'POST' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Publish failed');
      }
      await fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Publish failed');
    } finally {
      setBusy(false);
    }
  };

  const publish = (a: Announcement) => {
    setConfirm({
      title: 'Publish announcement',
      message: `Publish "${a.title}" to all ${audienceSize} employees? It cannot be edited afterwards.`,
      confirmLabel: 'Publish',
      run: () => void doPublish(a),
    });
  };

  const doRemove = async (a: Announcement) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/platform/announcement/${a.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Failed');
      }
      await fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed');
    } finally {
      setBusy(false);
    }
  };

  const remove = (a: Announcement) => {
    const isDraft = a.status === 'DRAFT';
    setConfirm({
      title: isDraft ? 'Delete draft' : 'Archive announcement',
      message: isDraft ? `Delete draft "${a.title}"?` : `Archive "${a.title}"? Employees will stop seeing it.`,
      confirmLabel: isDraft ? 'Delete' : 'Archive',
      run: () => void doRemove(a),
    });
  };

  const startEdit = (a: Announcement) => {
    setEditingId(a.id);
    setForm({
      title: a.title,
      body: a.body,
      category: a.category,
      priority: a.priority,
      expiresAt: a.expiresAt ? a.expiresAt.slice(0, 10) : '',
    });
    setShowForm(true);
  };

  const labelClass = 'mb-1 block text-xs font-medium';

  const columns: Column<Announcement>[] = [
    {
      key: 'title',
      label: 'Title',
      render: (a) => (
        <span className="inline-flex items-center gap-2 font-medium">
          {a.title}
          {a.priority === 'IMPORTANT' && <StatusBadge tone="danger">IMPORTANT</StatusBadge>}
        </span>
      ),
    },
    { key: 'category', label: 'Category' },
    {
      key: 'status',
      label: 'Status',
      render: (a) => <StatusBadge tone={STATUS_TONE[a.status] ?? 'neutral'}>{a.status}</StatusBadge>,
    },
    { key: 'published', label: 'Published', render: (a) => fullDate(a.publishedAt) },
    {
      key: 'read',
      label: 'Read',
      render: (a) => (a.status === 'DRAFT' ? '—' : `${a.readCount} of ${audienceSize}`),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Admin"
        title="Announcements & Circulars"
        description="Drafts stay editable until published — publishing freezes the text employees already saw."
        actions={
          <Button variant="primary" onClick={() => (showForm ? resetForm() : setShowForm(true))}>
            {showForm ? 'Cancel' : '+ New Announcement'}
          </Button>
        }
      />

      {showForm && (
        <SectionCard title={editingId ? 'Edit Draft' : 'New Announcement'}>
          <div className="space-y-3">
            <input
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Title"
              className="form-control"
            />
            <textarea
              value={form.body}
              onChange={(e) => setForm({ ...form, body: e.target.value })}
              placeholder="Announcement text…"
              rows={6}
              className="form-control"
            />
            <div className="flex flex-wrap gap-4">
              <div>
                <span className={labelClass} style={{ color: 'var(--text-secondary)' }}>
                  Category
                </span>
                <SearchableSelect
                  value={form.category}
                  options={CATEGORIES.map((c) => ({ label: c, value: c }))}
                  onChange={(v) => {
                    if (v !== '') setForm({ ...form, category: String(v) });
                  }}
                />
              </div>
              <div>
                <span className={labelClass} style={{ color: 'var(--text-secondary)' }}>
                  Priority
                </span>
                <SearchableSelect
                  value={form.priority}
                  options={PRIORITIES.map((c) => ({ label: c, value: c }))}
                  onChange={(v) => {
                    if (v !== '') setForm({ ...form, priority: String(v) });
                  }}
                />
              </div>
              <div>
                <span className={labelClass} style={{ color: 'var(--text-secondary)' }}>
                  Valid until (optional)
                </span>
                <input
                  type="date"
                  value={form.expiresAt}
                  onChange={(e) => setForm({ ...form, expiresAt: e.target.value })}
                  className="form-control"
                />
              </div>
            </div>
            <Button
              variant="primary"
              disabled={busy || form.title.trim().length < 3 || !form.body.trim()}
              onClick={() => void save()}
            >
              {editingId ? 'Save Draft' : 'Create Draft'}
            </Button>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Saved as a draft. Nothing reaches employees until you publish it.
            </p>
          </div>
        </SectionCard>
      )}

      <DataTable
        variant="card"
        columns={columns}
        data={items}
        loading={loading}
        emptyMessage="No announcements yet."
        renderRowActions={(a) => (
          <>
            {a.status === 'DRAFT' && (
              <>
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => startEdit(a)}
                  className="hover:underline"
                  style={{ color: 'var(--color-info)' }}
                >
                  Edit
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => publish(a)}
                  className="hover:underline"
                  style={{ color: 'var(--color-success)' }}
                >
                  Publish
                </Button>
              </>
            )}
            {a.status !== 'ARCHIVED' && (
              <Button
                size="xs"
                variant="ghost"
                disabled={busy}
                onClick={() => remove(a)}
                className="hover:underline"
                style={{ color: 'var(--color-danger)' }}
              >
                {a.status === 'DRAFT' ? 'Delete' : 'Archive'}
              </Button>
            )}
          </>
        )}
      />

      <ConfirmDialog
        title={confirm?.title ?? ''}
        message={confirm?.message ?? ''}
        confirmLabel={confirm?.confirmLabel ?? 'Confirm'}
        isOpen={confirm !== null}
        onConfirm={() => confirm?.run()}
        onClose={() => setConfirm(null)}
      />
    </div>
  );
}
