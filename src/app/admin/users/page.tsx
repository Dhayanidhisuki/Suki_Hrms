/**
 * User Master (Administration > User & Access) — CRUD page using shared
 * components. Follows the companies/page.tsx pattern, plus a role select
 * (fetched from /api/admin/roles) and a password field that is required
 * only when adding a new user — editing without touching it leaves the
 * stored password hash untouched.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { usePageSize } from '@/hooks/usePageSize';
import { Button, DataTable, FormModal, ConfirmDialog, PageHeader, StatusBadge, useToast, type Column, type FieldDef, type FieldOption } from '@/components/ui';
import { ModuleKpiRow, type ModuleKpiItem } from '@/components/ui/ModuleKpiRow';
import { Globe, Smartphone } from 'lucide-react';
import { EMP_ID_LABEL } from '@/lib/employeeId';
import { LOGIN_CHANNELS, LOGIN_CHANNEL_LABEL, normalizeLoginChannel } from '@/lib/loginChannel';

const LOGIN_CHANNEL_OPTIONS: FieldOption[] = LOGIN_CHANNELS.map((c) => ({ label: LOGIN_CHANNEL_LABEL[c], value: c }));

interface User {
  id: number;
  email: string;
  loginId: string | null;
  roleId: number;
  isActive: boolean;
  loginLocked?: boolean;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  role: { id: number; code: string; name: string } | null;
  gateId?: number | null;
  gateName?: string | null;
  loginChannel?: string | null;
}

interface SeatCount {
  used: number;
  limit: number | null;
}

interface ApiResponse {
  data: User[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
  /** Web / app logins used against the limits superadmin set (null limit = none). */
  seats?: { web: SeatCount; app: SeatCount };
}

const seatFull = (s: SeatCount | undefined) => !!s && s.limit != null && s.used >= s.limit;

function seatCard(id: string, label: string, s: SeatCount | undefined, icon: ModuleKpiItem['icon']): ModuleKpiItem {
  if (!s) return { id, label, value: '—', icon };
  if (s.limit == null) return { id, label, value: s.used, subtext: 'No limit set', icon };
  const left = Math.max(0, s.limit - s.used);
  return {
    id,
    label,
    value: `${s.used} / ${s.limit}`,
    subtext: left > 0 ? `${left} left to create` : 'Limit reached — contact the Suki team',
    icon,
    badge: left > 0 ? { label: `${left} left`, type: left <= 2 ? 'warning' : 'success' } : { label: 'Full', type: 'danger' },
  };
}

/** Just enough of an Employee to power the Add User picker's auto-fill —
 * name, code (becomes Login ID), and the office/personal email fallback.
 * "Emp ID" throughout the rest of the app is oldEmployeeCode (the
 * company-issued code, may be blank) — employeeCode is the system-generated
 * "Reference ID", always present, used only as a fallback when
 * oldEmployeeCode is blank (same convention as employee-form-fields.ts's
 * toReportingManagerOptions). */
interface EmployeePickerRow {
  id: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  firstName: string;
  lastName: string;
  officeEmail: string | null;
  personalDetails: { personalEmail: string | null } | null;
}

/** The "Emp ID" used everywhere else in the app is oldEmployeeCode
 * (company-issued) — shown as-is, never substituting employeeCode (the
 * system-generated "Reference ID") when it's blank; it also becomes the
 * Login ID, so no fallback here. */
function employeeIdOf(e: EmployeePickerRow): string {
  return e.oldEmployeeCode ?? '';
}

export default function UsersPage() {
  const toast = useToast();
  const [records, setRecords] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = usePersistedState('search', '');
  const [page, setPage] = useState(1);
  const pager = usePageSize(20);
  const [pagination, setPagination] = useState({ page: 1, limit: pager.limit, total: 0, totalPages: 0 });

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});

  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [seats, setSeats] = useState<ApiResponse['seats']>();
  // "Limit reached — contact the Suki team" popup.
  const [limitMessage, setLimitMessage] = useState<string | null>(null);
  const [roleOptions, setRoleOptions] = useState<FieldOption[]>([]);
  // A Security login is created for exactly one gate — typed in here, from
  // the list the admin keeps at Visitor → Directory.
  const [securityRoleIds, setSecurityRoleIds] = useState<number[]>([]);
  const [gateOptions, setGateOptions] = useState<FieldOption[]>([]);

  // Employee ID picker (Add User only) — fetched once, keyed by id, so
  // picking one can synchronously derive Name / Login ID (via `compute`)
  // and suggest an Email (via `onFieldChange`) without a second round trip.
  const [employeeOptions, setEmployeeOptions] = useState<FieldOption[]>([]);
  const [employeesById, setEmployeesById] = useState<Record<number, EmployeePickerRow>>({});

  useEffect(() => {
    fetch('/api/admin/roles?limit=100')
      .then((r) => r.json())
      .then((json: { data: { id: number; name: string; code?: string; isActive: boolean }[] }) => {
        // Only offer active roles for assignment — an inactive role can
        // still be someone's current role (shown as-is on the row), but
        // shouldn't be newly assignable.
        setRoleOptions(
          json.data.filter((r) => r.isActive).map((r) => ({ label: r.name, value: r.id }))
        );
        setSecurityRoleIds(json.data.filter((r) => r.code === 'security').map((r) => r.id));
      })
      .catch(() => setRoleOptions([]));

    fetch('/api/visitor/gates')
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((json: { data: { id: number; name: string }[] }) =>
        setGateOptions((json.data ?? []).map((g) => ({ label: g.name, value: g.id })))
      )
      .catch(() => setGateOptions([]));

    fetch('/api/employees?limit=500')
      .then((r) => r.json())
      .then((json: { data: EmployeePickerRow[] }) => {
        const rows = json.data ?? [];
        setEmployeeOptions(
          rows.map((e) => ({
            label: employeeIdOf(e) ? `${employeeIdOf(e)} — ${e.firstName} ${e.lastName}` : `${e.firstName} ${e.lastName}`,
            value: e.id,
          }))
        );
        setEmployeesById(Object.fromEntries(rows.map((e) => [e.id, e])));
      })
      .catch(() => {
        setEmployeeOptions([]);
        setEmployeesById({});
      });
  }, []);

  const fields: FieldDef[] = [
    ...(editingId === null
      ? ([
          {
            name: 'employeeId',
            label: EMP_ID_LABEL,
            type: 'select',
            options: employeeOptions,
            helpText: 'Optional — link this login to an employee to auto-fill their name, email and login ID.',
          },
          {
            name: 'employeeName',
            label: 'Employee Name',
            type: 'text',
            compute: (v) => {
              const emp = v.employeeId ? employeesById[Number(v.employeeId)] : undefined;
              return emp ? `${emp.firstName} ${emp.lastName}` : '';
            },
            showIf: (v) => Boolean(v.employeeId),
          },
          {
            name: 'loginId',
            label: 'Login ID',
            type: 'text',
            compute: (v) => {
              const emp = v.employeeId ? employeesById[Number(v.employeeId)] : undefined;
              return emp ? employeeIdOf(emp) : '';
            },
            showIf: (v) => Boolean(v.employeeId),
            helpText: 'Set to the employee\'s own code.',
          },
        ] as FieldDef[])
      : []),
    { name: 'email', label: 'Email', type: 'text', required: true, placeholder: 'e.g. jane.doe@company.com', helpText: 'With an Emp ID picked: filled from their office email. If they have none, type it here — it is saved as their office email in Employee Master.' },
    {
      name: 'password',
      label: 'Password',
      type: 'password',
      required: editingId === null,
      helpText: editingId !== null ? 'Leave blank to keep the current password' : undefined,
    },
    { name: 'roleId', label: 'Role', type: 'select', required: true, options: roleOptions },
    {
      name: 'loginChannel',
      label: 'Login access',
      type: 'select',
      required: true,
      options: LOGIN_CHANNEL_OPTIONS,
      defaultValue: 'BOTH',
      helpText: 'Where this login can sign in: the website, the HRMS mobile app, or both.',
    },
    {
      name: 'gateId',
      label: 'Gate',
      type: 'select',
      options: gateOptions,
      required: true,
      showIf: (v) => securityRoleIds.includes(Number(v.roleId)),
      helpText: gateOptions.length
        ? 'The one gate this Security login works at — it can only see and scan passes issued for it.'
        : 'No gates yet — add them at Visitor → Directory first.',
    },
    { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
  ];

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(pager.limit), ...(search ? { search } : {}) });
      const res = await fetch(`/api/admin/users?${params}`);
      if (!res.ok) throw new Error('Failed to fetch');
      const json: ApiResponse = await res.json();
      setRecords(json.data);
      setPagination(json.pagination);
      setSeats(json.seats);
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
    // Both web and app logins used up: nothing can be created.
    if (seatFull(seats?.web) && seatFull(seats?.app)) {
      setLimitMessage(
        `All web (${seats!.web.used} of ${seats!.web.limit}) and app (${seats!.app.used} of ${seats!.app.limit}) logins are used. Contact the Suki team to add more logins.`,
      );
      return;
    }
    setEditingId(null);
    setInitialValues({ isActive: true, loginChannel: 'BOTH' });
    setModalOpen(true);
  };

  const handleEdit = (row: User) => {
    setEditingId(row.id);
    setInitialValues({
      email: row.email,
      roleId: row.roleId,
      gateId: row.gateId ?? undefined,
      loginChannel: normalizeLoginChannel(row.loginChannel),
      isActive: row.isActive,
    });
    setModalOpen(true);
  };

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const payload: Record<string, unknown> = {
      email: values.email,
      roleId: Number(values.roleId),
      isActive: Boolean(values.isActive),
      gateId: securityRoleIds.includes(Number(values.roleId)) && values.gateId ? Number(values.gateId) : null,
      loginChannel: normalizeLoginChannel(String(values.loginChannel ?? '')),
    };
    if (values.password) {
      payload.password = values.password;
    }
    if (editingId === null && values.employeeId) {
      payload.employeeId = Number(values.employeeId);
    }

    const url = editingId ? `/api/admin/users/${editingId}` : '/api/admin/users';
    const method = editingId ? 'PUT' : 'POST';

    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const err = await res.json();
      if (err.code === 'LOGIN_LIMIT') setLimitMessage(err.error);
      throw new Error(err.error ?? 'Save failed');
    }

    fetchData();
  };

  // Clears the 15-minute lock after 5 wrong passwords (security audit 2026-11-07).
  const handleUnlock = async (id: number) => {
    const res = await fetch(`/api/admin/users/${id}/unlock`, { method: 'POST' });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      toast.error(err.error ?? 'Unlock failed');
      return;
    }
    toast.success('Sign-in unlocked');
    fetchData();
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/admin/users/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json();
      toast.error(err.error ?? 'Delete failed');
      return;
    }
    fetchData();
  };

  const columns: Column<User>[] = [
    { key: 'email', label: 'Email', sortable: true, className: 'font-medium' },
    { key: 'loginId', label: 'Login ID', render: (row) => row.loginId ?? '—' },
    { key: 'role', label: 'Role', render: (row) => row.role?.name ?? '—' },
    { key: 'loginChannel', label: 'Login access', render: (row) => LOGIN_CHANNEL_LABEL[normalizeLoginChannel(row.loginChannel)] },
    { key: 'gateName', label: 'Gate', render: (row) => row.gateName ?? '—' },
    {
      key: 'isActive',
      label: 'Status',
      render: (row) => <StatusBadge tone={row.isActive ? 'success' : 'danger'}>{row.isActive ? 'Active' : 'Inactive'}</StatusBadge>,
    },
    {
      key: 'loginLocked',
      label: 'Sign-in',
      render: (row) =>
        row.loginLocked ? (
          <span className="inline-flex items-center gap-2">
            <StatusBadge tone="warning">Locked</StatusBadge>
            <Button variant="secondary" size="sm" onClick={(e) => { e.stopPropagation(); void handleUnlock(row.id); }}>Unlock</Button>
          </span>
        ) : (
          <span className="text-[var(--text-muted)]">OK</span>
        ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Admin"
        title="Users"
        description="Login accounts and the role each one holds. Editing without a new password leaves the stored hash untouched."
        actions={
          <Button variant="primary" onClick={handleAdd}>
            + Add User
          </Button>
        }
      />

      <ModuleKpiRow
        columns={2}
        className="!mb-0"
        items={[
          seatCard('web', 'Web logins', seats?.web, Globe),
          seatCard('app', 'App logins', seats?.app, Smartphone),
        ]}
      />

      <DataTable
        variant="card"
        columns={columns}
        data={records}
        pagination={pagination}
        loading={loading}
        searchValue={search}
        searchPlaceholder="Search by email..."
        onSearchChange={(v) => {
          setSearch(v);
          setPage(1);
        }}
        onPageChange={setPage}
        pageSize={pager.pageSize}
        onPageSizeChange={(n) => { pager.setPageSize(n); setPage(1); }}
        onEdit={handleEdit}
        onDelete={(row) => setDeleteId(row.id)}
      />

      <FormModal
        title={editingId ? 'Edit User' : 'Add User'}
        fields={fields}
        initialValues={initialValues}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitLabel={editingId ? 'Update' : 'Create'}
        onFieldChange={(name, value) => {
          // One-time suggestion when an Employee is picked — the employee's
          // office email, or blank when none is set (the admin then types one
          // and it is saved to the employee's office email on Create). Doesn't
          // fire again on later edits, so it never fights a manual correction.
          if (name !== 'employeeId') return;
          const emp = value ? employeesById[Number(value)] : undefined;
          if (!emp) return;
          return { email: emp.officeEmail || '' };
        }}
      />

      <ConfirmDialog
        title="Delete User"
        message="Are you sure you want to soft-delete this user? Their account will be deactivated and they will no longer be able to sign in."
        isOpen={deleteId !== null}
        onConfirm={() => deleteId && handleDelete(deleteId)}
        onClose={() => setDeleteId(null)}
      />

      <ConfirmDialog
        title="Login limit reached"
        message={limitMessage ?? ''}
        confirmLabel="OK"
        cancelLabel="Close"
        tone="primary"
        layer="nested"
        isOpen={limitMessage !== null}
        onConfirm={() => setLimitMessage(null)}
        onClose={() => setLimitMessage(null)}
      />
    </div>
  );
}
