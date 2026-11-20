/**
 * Role Master (Administration > User & Access) — CRUD page using shared
 * components. Clicking a role name expands its module/permission toggle
 * panel (RoleModuleAccessPanel) below the row — same UX as the superadmin
 * Companies page.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { usePageSize } from '@/hooks/usePageSize';
import { Button, DataTable, FormModal, ConfirmDialog, PageHeader, StatusBadge, useToast, type Column, type FieldDef } from '@/components/ui';
import { RoleModuleAccessPanel } from './RoleModuleAccessPanel';

interface Role {
  id: number;
  code: string;
  name: string;
  description: string | null;
  isActive: boolean;
  essServicesEnabled: boolean;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  _count: { rolePermissions: number };
}

interface ApiResponse {
  data: Role[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

const fields: FieldDef[] = [
  { name: 'code', label: 'Code', type: 'text', required: true, placeholder: 'e.g. hr-admin' },
  { name: 'name', label: 'Name', type: 'text', required: true, placeholder: 'e.g. HR Admin' },
  { name: 'description', label: 'Description', type: 'textarea', placeholder: 'Optional description' },
  { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
];

export default function RolesPage() {
  const toast = useToast();
  const [records, setRecords] = useState<Role[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = usePersistedState('search', '');
  const [page, setPage] = useState(1);
  const pager = usePageSize(20);
  const [pagination, setPagination] = useState({ page: 1, limit: pager.limit, total: 0, totalPages: 0 });

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});

  const [deleteId, setDeleteId] = useState<number | null>(null);
  // Clicking a role name drops its module-access panel down below the row —
  // same UX as the superadmin Companies page's CompanyModulePanel.
  const [expandedRole, setExpandedRole] = useState<Role | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(pager.limit), ...(search ? { search } : {}) });
      const res = await fetch(`/api/admin/roles?${params}`);
      if (!res.ok) throw new Error('Failed to fetch');
      const json: ApiResponse = await res.json();
      setRecords(json.data);
      setPagination(json.pagination);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [page, pager.limit, search, toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleAdd = () => {
    setEditingId(null);
    setInitialValues({ isActive: true });
    setModalOpen(true);
  };

  const handleEdit = (row: Role) => {
    setEditingId(row.id);
    setInitialValues({
      code: row.code,
      name: row.name,
      description: row.description ?? '',
      isActive: row.isActive,
    });
    setModalOpen(true);
  };

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const payload = {
      ...values,
      description: values.description || null,
    };

    const url = editingId ? `/api/admin/roles/${editingId}` : '/api/admin/roles';
    const method = editingId ? 'PUT' : 'POST';

    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Save failed');
    }

    fetchData();
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/admin/roles/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json();
      toast.error(err.error ?? 'Delete failed');
      return;
    }
    fetchData();
  };

  const columns: Column<Role>[] = [
    { key: 'code', label: 'Code', sortable: true, className: 'font-medium' },
    {
      key: 'name',
      label: 'Name',
      render: (row) => (
        <button
          onClick={() => setExpandedRole((cur) => (cur?.id === row.id ? null : row))}
          className="flex items-center gap-1.5 text-left font-medium hover:underline"
          style={{ color: 'var(--accent)' }}
          title="Module access — expand the toggle panel below"
        >
          <span>{row.name}</span>
          <span className="text-[10px]">{expandedRole?.id === row.id ? '▲' : '▼'}</span>
        </button>
      ),
    },
    { key: 'permissions', label: 'Permissions', render: (row) => row._count.rolePermissions },
    {
      key: 'isActive',
      label: 'Status',
      render: (row) => <StatusBadge tone={row.isActive ? 'success' : 'danger'}>{row.isActive ? 'Active' : 'Inactive'}</StatusBadge>,
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Admin"
        title="Roles"
        description="Roles bundle permissions; assign one to each user, then scope the records it can touch from User Scopes."
        actions={
          <Button variant="primary" onClick={handleAdd}>
            + Add Role
          </Button>
        }
      />

      <DataTable
        variant="card"
        columns={columns}
        data={records}
        pagination={pagination}
        loading={loading}
        searchValue={search}
        onSearchChange={(v) => {
          setSearch(v);
          setPage(1);
        }}
        onPageChange={setPage}
        pageSize={pager.pageSize}
        onPageSizeChange={(n) => { pager.setPageSize(n); setPage(1); }}
        onEdit={handleEdit}
        onDelete={(row) => setDeleteId(row.id)}
        renderExpandedRow={(row) =>
          expandedRole?.id === row.id ? (
            <div
              className="rounded-2xl border p-5 shadow-sm"
              style={{
                borderColor: 'var(--border, #e2e8f0)',
                backgroundColor: 'var(--card, #fff)',
                borderLeft: '3px solid var(--accent)',
              }}
            >
              <div className="mb-4 flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--border, #e2e8f0)' }}>
                <h2 className="text-base font-semibold" style={{ color: 'var(--foreground)' }}>
                  Module Management
                </h2>
                <button
                  onClick={() => setExpandedRole(null)}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-sm transition hover:opacity-70"
                  style={{ color: 'var(--text-muted)', backgroundColor: 'color-mix(in srgb, var(--border, #e2e8f0) 35%, transparent)' }}
                  title="Close"
                >
                  ✕
                </button>
              </div>
              <RoleModuleAccessPanel roleId={row.id} roleName={row.name} />
            </div>
          ) : null
        }
      />

      <FormModal
        title={editingId ? 'Edit Role' : 'Add Role'}
        fields={fields}
        initialValues={initialValues}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitLabel={editingId ? 'Update' : 'Create'}
      />

      <ConfirmDialog
        title="Delete Role"
        message="Are you sure you want to soft-delete this role? It will be marked inactive and hidden from lists. Blocked if any active users are still assigned to it — reassign them first."
        isOpen={deleteId !== null}
        onConfirm={() => deleteId && handleDelete(deleteId)}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}
