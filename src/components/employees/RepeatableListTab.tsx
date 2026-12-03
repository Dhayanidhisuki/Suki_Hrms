/**
 * Generic repeatable-record tab: a themed list (DataTable) + Add/Edit
 * (FormModal) + Delete (ConfirmDialog), scoped to one employee. Backs
 * Education, Experience, Dependents, Emergency Contacts, and Skill Matrix —
 * all of which are otherwise identical CRUD shapes against
 * /api/employees/[id]/<resource>[/[recordId]].
 */

'use client';

import { useEmployeeTabReadOnly } from './tabAccess';
import { useState, useEffect, useCallback, type ComponentProps, type ReactNode } from 'react';
import { Button, DataTable, FormModal, ConfirmDialog, useToast, type Column, type FieldDef } from '@/components/ui';
import { SectionCard } from './SectionCard';

interface RecordBase {
  id: number;
}

export interface RepeatableListTabProps<T extends RecordBase> {
  apiBasePath: string; // e.g. `/api/employees/5/education`
  title: string;
  /** Section-header icon (see SectionIcon). */
  icon?: ReactNode;
  addLabel: string;
  fields: FieldDef[];
  columns: Column<T>[];
  toFormValues?: (row: T) => Record<string, string | number | boolean | undefined>;
  emptyMessage?: string;
  deleteConfirmMessage?: string;
  /**
   * Short human label for one row (e.g. "B.E., Anna University"), named in
   * the delete confirmation so it reads "Delete education: B.E., Anna
   * University?" instead of a generic "this record". Omit to fall back to
   * the untitled `deleteConfirmMessage` behavior.
   */
  rowLabel?: (row: T) => string;
  /** Bump to refetch the list — for a caller-owned dialog that changes what
   * the rows show (e.g. the Assets tab's photo count). */
  refreshKey?: number;
  /** Passed to the form: fill other fields when one changes (e.g. the asset
   * type's make and model when the type is picked). See FormModal. */
  onFieldChange?: ComponentProps<typeof FormModal>['onFieldChange'];
  /** Open the Add form with these values, once per `key` — for a link that
   * lands here to add a record (e.g. Asset Masters → Allocate). Ignored on a
   * read-only tab. */
  openAddWith?: { key: string; values: Record<string, string | number | boolean | undefined> } | null;
}

export default function RepeatableListTab<T extends RecordBase>({
  apiBasePath,
  title,
  icon,
  addLabel,
  fields,
  columns,
  toFormValues,
  emptyMessage = 'No records yet.',
  deleteConfirmMessage = 'Are you sure you want to delete this record? This cannot be undone.',
  rowLabel,
  refreshKey,
  onFieldChange,
  openAddWith,
}: RepeatableListTabProps<T>) {
  const toast = useToast();
  const [records, setRecords] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteRow, setDeleteRow] = useState<T | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(apiBasePath);
      if (!res.ok) throw new Error('Failed to fetch');
      const json = await res.json();
      setRecords(json.data ?? json);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [apiBasePath, toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData, refreshKey]);

  const readOnly = useEmployeeTabReadOnly();

  // Adjusted while rendering (not in an effect) so the form opens on the same pass.
  const [openedKey, setOpenedKey] = useState<string | null>(null);
  if (openAddWith && !readOnly && openAddWith.key !== openedKey) {
    setOpenedKey(openAddWith.key);
    setEditingId(null);
    setInitialValues(openAddWith.values);
    setModalOpen(true);
  }

  const handleAdd = () => {
    setEditingId(null);
    setInitialValues({});
    setModalOpen(true);
  };

  const handleEdit = (row: T) => {
    setEditingId(row.id);
    setInitialValues(
      toFormValues
        ? toFormValues(row)
        : (Object.fromEntries(
            Object.entries(row).filter(([, v]) => v === null || typeof v !== 'object')
          ) as Record<string, string | number | boolean | undefined>)
    );
    setModalOpen(true);
  };

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const url = editingId ? `${apiBasePath}/${editingId}` : apiBasePath;
    const method = editingId ? 'PUT' : 'POST';
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(values),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Save failed');
    }
    fetchData();
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`${apiBasePath}/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json();
      toast.error(err.error ?? 'Delete failed');
      return;
    }
    fetchData();
  };

  return (
    <SectionCard
      icon={icon}
      title={title}
      action={
        readOnly ? undefined : (
          <Button variant="primary" size="sm" onClick={handleAdd}>
            {addLabel}
          </Button>
        )
      }
    >
      <div className="space-y-4">
      <DataTable
        columns={columns}
        data={records}
        loading={loading}
        onEdit={readOnly ? undefined : handleEdit}
        onDelete={readOnly ? undefined : (row) => setDeleteRow(row)}
        emptyMessage={emptyMessage}
        variant="card"
      />

      <FormModal
        title={editingId ? `Edit — ${title}` : addLabel}
        fields={fields}
        initialValues={initialValues}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        onFieldChange={onFieldChange}
        submitLabel={editingId ? 'Update' : 'Add'}
      />

      <ConfirmDialog
        title={deleteRow && rowLabel ? `Delete ${title.replace(/s$/, '').toLowerCase()}: ${rowLabel(deleteRow)}?` : `Delete ${title} record`}
        message={deleteConfirmMessage}
        isOpen={deleteRow !== null}
        onConfirm={() => deleteRow && handleDelete(deleteRow.id)}
        onClose={() => setDeleteRow(null)}
      />
      </div>
    </SectionCard>
  );
}
