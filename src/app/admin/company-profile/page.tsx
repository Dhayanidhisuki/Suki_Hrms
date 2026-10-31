/**
 * Administration > Company Profile — the caller's own company's letterhead
 * identity: name, registered address, contact and statutory header fields.
 * GET/PATCH /api/admin/company-profile (masters.org.view/.edit); code and
 * active state are superadmin-only and intentionally not editable here.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { Button, Checkbox, FormModal, PageHeader, SectionCard, Spinner, useToast, type FieldDef } from '@/components/ui';
import { DetailGrid } from '@/components/employees/SectionCard';

interface CompanyProfile {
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
  address: string | null;
  factoryRegNo: string | null;
  isActive: boolean;
}

const FIELDS: FieldDef[] = [
  { name: 'name', label: 'Company Name', type: 'text', required: true },
  { name: 'description', label: 'Description', type: 'textarea' },
  { name: 'addressLine1', label: 'Registered Address Line 1', type: 'text' },
  { name: 'addressLine2', label: 'Registered Address Line 2', type: 'text' },
  { name: 'city', label: 'City', type: 'text' },
  { name: 'state', label: 'State', type: 'text' },
  { name: 'pincode', label: 'PIN Code', type: 'text', maxLength: 10 },
  { name: 'phone', label: 'Phone', type: 'text' },
  { name: 'email', label: 'Email', type: 'email' },
  { name: 'address', label: 'Printed Address (letterhead / statutory forms)', type: 'textarea', helpText: 'Shown as a single address block on payslips and compliance forms' },
  { name: 'factoryRegNo', label: 'Factory Registration No.', type: 'text', helpText: 'Printed on Form 25B / statutory headers (e.g. TVR-09353)' },
];

export default function CompanyProfilePage() {
  const toast = useToast();
  const [company, setCompany] = useState<CompanyProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);

  const load = useCallback(() => {
    fetch('/api/admin/company-profile')
      .then(async (r) => {
        if (!r.ok) {
          const j = await r.json().catch(() => ({}));
          throw new Error(j.error ?? 'Failed to load company profile');
        }
        return r.json();
      })
      .then(setCompany)
      .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to load'))
      .finally(() => setLoading(false));
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  // ESS self-edit switch — null until loaded (or when the caller can't read it).
  const [selfEdit, setSelfEdit] = useState<boolean | null>(null);
  const [selfEditSaving, setSelfEditSaving] = useState(false);
  useEffect(() => {
    fetch('/api/admin/ess-self-edit')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setSelfEdit(j ? Boolean(j.enabled) : null))
      .catch(() => setSelfEdit(null));
  }, []);

  async function toggleSelfEdit(enabled: boolean) {
    setSelfEditSaving(true);
    try {
      const res = await fetch('/api/admin/ess-self-edit', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to save');
      setSelfEdit(Boolean(j.enabled));
      toast.success(enabled ? 'Employees can now edit their own profile.' : 'Employee self-editing turned off.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save');
    } finally {
      setSelfEditSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Administration"
        title="Company Profile"
        description="Letterhead identity — printed on payslips, F&F statements and statutory forms."
      />

      <SectionCard
        title={company ? `${company.name} (${company.code})` : 'Company'}
        actions={<Button variant="primary" size="sm" onClick={() => setEditing(true)} disabled={!company}>Edit Profile</Button>}
      >
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : !company ? (
          <p className="py-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>Company profile unavailable.</p>
        ) : (
          <DetailGrid
            items={[
              { label: 'Code', value: company.code },
              { label: 'Name', value: company.name },
              { label: 'Description', value: company.description ?? '—' },
              { label: 'Registered Address', value: [company.addressLine1, company.addressLine2, company.city, company.state, company.pincode].filter(Boolean).join(', ') || '—' },
              { label: 'Phone', value: company.phone ?? '—' },
              { label: 'Email', value: company.email ?? '—' },
              { label: 'Printed Address', value: company.address ?? '—' },
              { label: 'Factory Reg. No.', value: company.factoryRegNo ?? '—' },
              { label: 'Status', value: company.isActive ? 'Active' : 'Inactive' },
            ]}
          />
        )}
      </SectionCard>

      <SectionCard
        title="Employee Self-Service Editing"
        description="When on, employees can update their own profile (personal, address, bank, IDs, education, experience, family, skills) from ESS. Changes go straight into Employee Master. Emp ID, org placement, joining date, status, salary and shift always stay with HR."
      >
        {selfEdit === null ? (
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Setting unavailable.</p>
        ) : (
          <Checkbox
            checked={selfEdit}
            disabled={selfEditSaving}
            onChange={toggleSelfEdit}
            label={selfEdit ? 'Employees can edit their own profile' : 'Employees see their profile read-only'}
          />
        )}
      </SectionCard>

      <FormModal
        isOpen={editing}
        onClose={() => setEditing(false)}
        title="Edit Company Profile"
        fields={FIELDS}
        initialValues={company ? { ...company } as Record<string, string | number | boolean> : undefined}
        layout="two-column"
        onSubmit={async (values) => {
          const res = await fetch('/api/admin/company-profile', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(values),
          });
          if (!res.ok) {
            const j = await res.json().catch(() => ({}));
            throw new Error(j.error ?? 'Save failed');
          }
          toast.success('Company profile saved.');
          setEditing(false);
          setCompany(await res.json());
        }}
        submitLabel="Save Profile"
      />
    </div>
  );
}
