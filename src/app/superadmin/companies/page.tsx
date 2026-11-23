/**
 * Company (tenant) management — superadmin only.
 * Pattern A: simple master (code, name, description), plus:
 * - Adding a company also asks for its admin password up front, chaining
 *   POST /api/superadmin/companies then POST .../bootstrap-admin so the
 *   company and its first login are created in one step.
 * - An "Admin Login" action per row opens the same password modal to
 *   reset an existing login's password later.
 * - isActive has its own quick toggle (eye icon in the Actions column,
 *   see renderRowActions) instead of living in the edit form, since
 *   deactivating a company has real consequences (blocks its logins).
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { DataTable, FormModal, ConfirmDialog, PageHeader, Button, SearchableSelect, StatusBadge, Alert, useToast, type Column, type FieldDef } from '@/components/ui';
import { CompanyModulePanel } from '@/components/superadmin/CompanyModulePanel';
import { usePageSize } from '@/hooks/usePageSize';

interface Company {
  id: number;
  code: string;
  name: string;
  description: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  phone: string | null;
  email: string | null;
  isActive: boolean;
  biometricSyncEnabled: boolean;
  appSyncEnabled: boolean;
  hrmsAttendancePunchEnabled: boolean;
  webLoginLimit: number | null;
  appLoginLimit: number | null;
  loginSeats?: { web: { used: number; limit: number | null }; app: { used: number; limit: number | null } };
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  admin: { email: string; isActive: boolean } | null;
}

interface ApiResponse {
  data: Company[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

// Edit only touches code/name/description — password is a separate action
// (Reset Password) and isActive has its own toggle (eye icon), both with
// real consequences that shouldn't be bundled into a plain field edit.
const editFields: FieldDef[] = [
  { name: 'code', label: 'Code', type: 'text', required: true, placeholder: 'e.g. KUNAERO' },
  { name: 'name', label: 'Name', type: 'text', required: true, placeholder: 'e.g. KUN Aerospace Private Limited' },
  { name: 'description', label: 'Description', type: 'textarea', placeholder: 'Optional description' },
  // Registered address — printed on the letterhead of every payslip, letter
  // and F&F statement this company issues.
  { name: 'addressLine1', label: 'Address line 1', type: 'text', placeholder: 'e.g. Plot No. 22 & 23, Ambattur Industrial Estate' },
  { name: 'addressLine2', label: 'Address line 2', type: 'text', placeholder: 'Optional' },
  { name: 'city', label: 'City', type: 'text', placeholder: 'e.g. Chennai' },
  { name: 'state', label: 'State', type: 'text', placeholder: 'e.g. Tamil Nadu' },
  { name: 'pincode', label: 'Pincode', type: 'text', maxLength: 10, placeholder: 'e.g. 600058' },
  { name: 'phone', label: 'Phone', type: 'text', placeholder: 'Optional — shown on letterhead' },
  { name: 'email', label: 'Email', type: 'text', placeholder: 'Optional — shown on letterhead' },
  // How many logins the company may create on Admin › Users (the company's own admin login is not counted).
  { name: 'webLoginLimit', label: 'Web login limit', type: 'number', min: 0, placeholder: 'No limit', helpText: 'Leave blank for no limit.' },
  { name: 'appLoginLimit', label: 'App login limit', type: 'number', min: 0, placeholder: 'No limit', helpText: 'Leave blank for no limit.' },
];

// Only "Admin" (company-admin) exists today — add more of this company's
// starter roles here as they're introduced, no other change needed since
// the API already accepts any role code it seeded (see bootstrap-admin).
const ROLE_OPTIONS = [{ label: 'Admin', value: 'company-admin' }];

// Add asks for the admin password (and role) up front too, so creating a
// company and its first login is one step instead of two.
const addFields: FieldDef[] = [
  ...editFields,
  { name: 'role', label: 'Role', type: 'select', required: true, options: ROLE_OPTIONS, defaultValue: 'company-admin' },
  { name: 'password', label: 'Admin Password', type: 'password', required: true, placeholder: 'At least 6 characters' },
  { name: 'confirmPassword', label: 'Confirm Admin Password', type: 'password', required: true },
];

const EyeIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7Z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

const EyeOffIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a17.6 17.6 0 0 1-2.16 3.19M6.42 6.42C3.5 8.34 1 11.5 1 12s4 8 11 8a9.9 9.9 0 0 0 5.14-1.42" />
    <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
    <path d="M1 1l22 22" />
  </svg>
);

const passwordFields: FieldDef[] = [
  // Admin Email is its own editable field — the login address can be changed
  // here (default admin@<code>.suki.hrms is prefilled by the modal). Keep it
  // out of the Role select; it is not a role.
  { name: 'adminEmail', label: 'Admin Email', type: 'email', required: true, placeholder: 'e.g. admin@kunaero.suki.hrms' },
  { name: 'role', label: 'Role', type: 'select', required: true, options: ROLE_OPTIONS, defaultValue: 'company-admin' },
  { name: 'password', label: 'New Password', type: 'password', required: true, placeholder: 'At least 6 characters' },
  { name: 'confirmPassword', label: 'Confirm Password', type: 'password', required: true },
];

// Same derivation the bootstrap-admin API uses for a company's default
// login address — prefilled so the common case is read-only, still editable.
function derivedAdminEmail(code: string): string {
  return `admin@${code.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.suki.hrms`;
}

export default function SuperadminCompaniesPage() {
  const toast = useToast();
  const [records, setRecords] = useState<Company[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const pager = usePageSize(20);
  const [pagination, setPagination] = useState({ page: 1, limit: pager.limit, total: 0, totalPages: 0 });

  const [modalOpen, setModalOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<Company | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});

  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [passwordModalRow, setPasswordModalRow] = useState<Company | null>(null);
  const [toggleBusyId, setToggleBusyId] = useState<number | null>(null);
  const [sourceToggleBusy, setSourceToggleBusy] = useState<string | null>(null);
  // Clicking a company name drops its module-access panel down below the
  // table — the same CompanyModulePanel the dedicated /modules page renders.
  const [expandedCompany, setExpandedCompany] = useState<Company | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(pager.limit), ...(search ? { search } : {}), ...(statusFilter ? { isActive: statusFilter } : {}) });
      const res = await fetch(`/api/superadmin/companies?${params}`);
      if (!res.ok) throw new Error('Failed to fetch');
      const json: ApiResponse = await res.json();
      setRecords(json.data);
      setPagination(json.pagination);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [page, pager.limit, search, statusFilter, toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleAdd = async () => {
    setEditingRow(null);
    // Auto-generate the next sequential code (CC01, CC02, ...) from every
    // existing company code — fetches beyond the current page so the number
    // can't collide. Still editable if the superadmin wants a custom one.
    let nextCode = 'CC01';
    try {
      const res = await fetch('/api/superadmin/companies?limit=500');
      if (res.ok) {
        const json = await res.json();
        let max = 0;
        for (const c of json.data ?? []) {
          const m = /^CC(\d+)$/i.exec(String(c.code ?? ''));
          if (m) max = Math.max(max, parseInt(m[1], 10));
        }
        nextCode = `CC${String(max + 1).padStart(2, '0')}`;
      }
    } catch {
      // fall back to CC01
    }
    setInitialValues({ role: 'company-admin', code: nextCode });
    setModalOpen(true);
  };

  const handleEdit = (row: Company) => {
    setEditingRow(row);
    setInitialValues({
      code: row.code,
      name: row.name,
      description: row.description ?? '',
      addressLine1: row.addressLine1 ?? '',
      addressLine2: row.addressLine2 ?? '',
      city: row.city ?? '',
      state: row.state ?? '',
      pincode: row.pincode ?? '',
      phone: row.phone ?? '',
      email: row.email ?? '',
      webLoginLimit: row.webLoginLimit ?? '',
      appLoginLimit: row.appLoginLimit ?? '',
    });
    setModalOpen(true);
  };

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    // isActive and the three attendance-source flags are never edited
    // through this form — each has its own toggle (Actions column /
    // Attendance Sources column) since they have real consequences, so
    // preserve the row's current values rather than letting the API
    // default them back on every edit.
    const payload = {
      code: values.code,
      name: values.name,
      description: values.description || null,
      addressLine1: values.addressLine1 || null,
      addressLine2: values.addressLine2 || null,
      city: values.city || null,
      state: values.state || null,
      pincode: values.pincode || null,
      phone: values.phone || null,
      email: values.email || null,
      isActive: editingRow?.isActive ?? true,
      biometricSyncEnabled: editingRow?.biometricSyncEnabled ?? true,
      appSyncEnabled: editingRow?.appSyncEnabled ?? true,
      hrmsAttendancePunchEnabled: editingRow?.hrmsAttendancePunchEnabled ?? false,
      // Blank = no limit.
      webLoginLimit: values.webLoginLimit === '' || values.webLoginLimit == null ? null : Number(values.webLoginLimit),
      appLoginLimit: values.appLoginLimit === '' || values.appLoginLimit == null ? null : Number(values.appLoginLimit),
    };

    if (editingRow) {
      const res = await fetch(`/api/superadmin/companies/${editingRow.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error ?? 'Save failed');
      }
      fetchData();
      return;
    }

    // Add: validate the admin password, create the company, then bootstrap
    // its first login with that password — one step for superadmin.
    const password = String(values.password ?? '');
    const confirmPassword = String(values.confirmPassword ?? '');
    if (password !== confirmPassword) {
      throw new Error('Passwords do not match.');
    }

    const createRes = await fetch('/api/superadmin/companies', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!createRes.ok) {
      const err = await createRes.json();
      throw new Error(err.error ?? 'Save failed');
    }
    const company = await createRes.json();

    const bootstrapRes = await fetch(`/api/superadmin/companies/${company.id}/bootstrap-admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password, role: String(values.role ?? 'company-admin') }),
    });
    const bootstrapJson = await bootstrapRes.json();
    if (!bootstrapRes.ok) {
      // Company was created but the login wasn't — surface that clearly
      // rather than a generic failure, since retrying "Create" would now
      // 409 on the duplicate code.
      throw new Error(
        `Company created, but admin login failed: ${bootstrapJson.error ?? 'unknown error'}. Use "Create Login" on its row to retry.`
      );
    }

    toast.success(`${bootstrapJson.message} (${bootstrapJson.user.email})`);
    fetchData();
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/superadmin/companies/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json();
      toast.error(err.error ?? 'Delete failed');
      return;
    }
    fetchData();
  };

  const handleToggleActive = async (row: Company) => {
    setToggleBusyId(row.id);
    try {
      const res = await fetch(`/api/superadmin/companies/${row.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: row.code,
          name: row.name,
          description: row.description,
          isActive: !row.isActive,
          biometricSyncEnabled: row.biometricSyncEnabled,
          appSyncEnabled: row.appSyncEnabled,
          hrmsAttendancePunchEnabled: row.hrmsAttendancePunchEnabled,
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error ?? 'Failed to update status');
      }
      fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setToggleBusyId(null);
    }
  };

  type AttendanceSourceField = 'biometricSyncEnabled' | 'appSyncEnabled' | 'hrmsAttendancePunchEnabled';

  // One handler for all three attendance-source toggles — any combination
  // may be on at once (reconcileAttendanceDay always takes the earliest in
  // / latest out across whichever sources actually contributed that day).
  const handleToggleSource = async (row: Company, field: AttendanceSourceField) => {
    setSourceToggleBusy(`${row.id}:${field}`);
    try {
      const res = await fetch(`/api/superadmin/companies/${row.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: row.code,
          name: row.name,
          description: row.description,
          isActive: row.isActive,
          biometricSyncEnabled: row.biometricSyncEnabled,
          appSyncEnabled: row.appSyncEnabled,
          hrmsAttendancePunchEnabled: row.hrmsAttendancePunchEnabled,
          [field]: !row[field],
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error ?? 'Failed to update attendance source setting');
      }
      fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setSourceToggleBusy(null);
    }
  };

  const handleSetPassword = async (values: Record<string, string | number | boolean>) => {
    const password = String(values.password ?? '');
    const confirmPassword = String(values.confirmPassword ?? '');
    if (password !== confirmPassword) {
      throw new Error('Passwords do not match.');
    }
    if (!passwordModalRow) return;

    const res = await fetch(`/api/superadmin/companies/${passwordModalRow.id}/bootstrap-admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        password,
        role: String(values.role ?? 'company-admin'),
        email: String(values.adminEmail ?? '').trim() || undefined,
      }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error ?? 'Failed to set admin login password');

    toast.success(`${json.message} (${json.user.email})`);
    fetchData();
  };

  const columns: Column<Company>[] = [
    { key: 'code', label: 'Code', sortable: true, className: 'font-medium' },
    {
      key: 'name',
      label: 'Name',
      render: (row) => (
        <button
          onClick={() => setExpandedCompany((cur) => (cur?.id === row.id ? null : row))}
          className="flex items-center gap-1.5 text-left font-medium hover:underline"
          style={{ color: 'var(--accent)' }}
          title="Module access — expand the toggle panel below"
        >
          <span>{row.name}</span>
          <span className="text-[10px]">{expandedCompany?.id === row.id ? '▲' : '▼'}</span>
        </button>
      ),
    },
    { key: 'description', label: 'Description', render: (row) => row.description ?? '—' },
    {
      key: 'isActive',
      label: 'Status',
      render: (row) => (
        <StatusBadge tone={row.isActive ? 'success' : 'danger'}>
          {row.isActive ? 'Active' : 'Inactive'}
        </StatusBadge>
      ),
    },
    {
      key: 'attendanceSources',
      label: 'Attendance Sources',
      render: (row) => (
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { field: 'biometricSyncEnabled' as const, label: 'Biometric' },
              { field: 'appSyncEnabled' as const, label: 'App' },
              { field: 'hrmsAttendancePunchEnabled' as const, label: 'HRMS' },
            ]
          ).map(({ field, label }) => (
            <button
              key={field}
              onClick={() => handleToggleSource(row, field)}
              disabled={sourceToggleBusy === `${row.id}:${field}`}
              title={`Click to ${row[field] ? 'disable' : 'enable'} ${label} attendance for this company`}
              className="cursor-pointer disabled:opacity-40"
            >
              <StatusBadge tone={row[field] ? 'success' : 'neutral'}>{label}</StatusBadge>
            </button>
          ))}
        </div>
      ),
    },
    {
      key: 'loginSeats',
      label: 'Logins (used / limit)',
      render: (row) => {
        const s = row.loginSeats;
        if (!s) return '—';
        const fmt = (c: { used: number; limit: number | null }) => `${c.used} / ${c.limit ?? '∞'}`;
        const full = (c: { used: number; limit: number | null }) => c.limit != null && c.used >= c.limit;
        return (
          <div className="flex flex-col gap-0.5 text-xs tabular-nums" style={{ color: 'var(--text-primary)' }}>
            <span style={full(s.web) ? { color: 'var(--color-danger-text)' } : undefined}>Web {fmt(s.web)}</span>
            <span style={full(s.app) ? { color: 'var(--color-danger-text)' } : undefined}>App {fmt(s.app)}</span>
          </div>
        );
      },
    },
    {
      key: 'adminLogin',
      label: 'Admin Login',
      render: (row) => (
        <div className="flex flex-col gap-0.5">
          {row.admin && (
            <span className="text-xs" style={{ color: 'var(--text-primary)' }}>
              {row.admin.email}
              {!row.admin.isActive && (
                <span className="ml-1" style={{ color: 'var(--color-danger-text)' }}>
                  (inactive)
                </span>
              )}
            </span>
          )}
          <button
            onClick={() => setPasswordModalRow(row)}
            className="cursor-pointer text-left text-xs font-medium hover:underline"
            style={{ color: 'var(--primary)' }}
          >
            {row.admin ? 'Reset Password' : 'Create Login'}
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Platform"
        title="Companies"
        description="Tenant companies on this HRMS instance — each gets a company-admin login at creation."
        actions={
          <Button variant="primary" onClick={handleAdd}>
            + Add Company
          </Button>
        }
      />

      <Alert tone="info">
        <strong>Attendance Sources</strong> column — click a badge to turn that attendance capture
        method on or off for this company. Any combination may be on at once (e.g. Suki runs
        Biometric + App; a company could run just Biometric, or add HRMS on top) — whichever
        sources are enabled, the earliest in-punch and latest out-punch across all of them is
        what gets recorded each day. <strong>Biometric</strong> and <strong>App</strong> default on
        (matching how every existing company already runs); <strong>HRMS</strong> (in-app GPS +
        camera punch) defaults off since it is a new capability.
      </Alert>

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
        filters={
          <div className="min-w-[150px]">
            <SearchableSelect
              value={statusFilter}
              options={[
                { label: 'Active', value: 'true' },
                { label: 'Inactive', value: 'false' },
              ]}
              placeholder="All Statuses"
              onChange={(v) => {
                setStatusFilter(String(v));
                setPage(1);
              }}
            />
          </div>
        }
        onPageChange={setPage}
        pageSize={pager.pageSize}
        onPageSizeChange={(n) => {
          pager.setPageSize(n);
          setPage(1);
        }}
        onEdit={handleEdit}
        onDelete={(row) => setDeleteId(row.id)}
        renderExpandedRow={(row) =>
          expandedCompany?.id === row.id ? (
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
                  onClick={() => setExpandedCompany(null)}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-sm transition hover:opacity-70"
                  style={{ color: 'var(--text-muted)', backgroundColor: 'color-mix(in srgb, var(--border, #e2e8f0) 35%, transparent)' }}
                  title="Close"
                >
                  ✕
                </button>
              </div>
              <CompanyModulePanel companyId={row.id} companyName={row.name} />
            </div>
          ) : null
        }
        renderRowActions={(row) => (
          <div className="flex items-center gap-2">
            <button
              onClick={() => handleToggleActive(row)}
              disabled={toggleBusyId === row.id}
              title={row.isActive ? 'Deactivate — blocks this company\'s logins' : 'Activate'}
              className="cursor-pointer hover:opacity-70 disabled:opacity-40"
              style={{ color: row.isActive ? 'var(--color-success)' : 'var(--color-danger)' }}
            >
              {row.isActive ? <EyeIcon /> : <EyeOffIcon />}
            </button>
          </div>
        )}
      />

      <FormModal
        title={editingRow ? 'Edit Company' : 'Add Company'}
        fields={editingRow ? editFields : addFields}
        initialValues={initialValues}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitLabel={editingRow ? 'Update' : 'Create'}
      />

      <ConfirmDialog
        title="Delete Company"
        message="Are you sure you want to soft-delete this company? It will be marked inactive and hidden from lists."
        isOpen={deleteId !== null}
        onConfirm={() => deleteId && handleDelete(deleteId)}
        onClose={() => setDeleteId(null)}
      />

      <FormModal
        title={passwordModalRow ? `${passwordModalRow.name} — ${passwordModalRow.admin ? 'Reset' : 'Set'} Admin Password` : ''}
        fields={passwordFields}
        initialValues={{
          role: 'company-admin',
          adminEmail: passwordModalRow?.admin?.email ?? (passwordModalRow ? derivedAdminEmail(passwordModalRow.code) : ''),
        }}
        isOpen={passwordModalRow !== null}
        onClose={() => setPasswordModalRow(null)}
        onSubmit={async (values) => {
          await handleSetPassword(values);
          setPasswordModalRow(null);
        }}
        submitLabel={passwordModalRow?.admin ? 'Reset Password' : 'Create Login'}
      />
    </div>
  );
}
