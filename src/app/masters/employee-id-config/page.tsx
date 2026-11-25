/**
 * Employee ID — how each new employee's Emp ID is numbered
 * (src/lib/employee/empIdPolicy.ts). Off = HR types it.
 *
 * API: GET/PUT /api/masters/employee-code-policy, its `empId` part. The
 * Reference ID kept beside it is created in the background and never shown.
 */

'use client';

import { useCallback, useEffect, useState } from 'react';
import { Hash, Info } from 'lucide-react';
import { Checkbox, Field, useToast, type FieldDef } from '@/components/ui';
import { useMastersPermissions } from '@/hooks/useMastersPermissions';
import { EMP_ID_LABEL } from '@/lib/employeeId';

interface EmpIdPolicy {
  auto: boolean;
  prefix: string;
  width: number;
  next: number;
  saved: boolean;
  nextEmpId: string;
}

interface Policy {
  empId: EmpIdPolicy;
  updatedAt?: string;
}

type Form = { auto: boolean; prefix: string; width: number | string; next: number | string };

const formOf = (p: EmpIdPolicy): Form => ({ auto: p.auto, prefix: p.prefix, width: p.width, next: p.next });

export default function EmployeeIdConfigPage() {
  const toast = useToast();
  const { masters } = useMastersPermissions();
  const canEdit = masters?.org ?? false;
  const [saved, setSaved] = useState<Policy | null>(null);
  const [form, setForm] = useState<Form>({ auto: false, prefix: '', width: 3, next: 1 });
  const [saving, setSaving] = useState(false);

  const fetchPolicy = useCallback(
    () =>
      fetch('/api/masters/employee-code-policy')
        .then((res) => {
          if (!res.ok) throw new Error();
          return res.json() as Promise<Policy>;
        })
        .then((p) => {
          setSaved(p);
          setForm(formOf(p.empId));
        })
        .catch(() => toast.error('Failed to load the employee ID settings')),
    [toast]
  );

  useEffect(() => {
    void fetchPolicy();
  }, [fetchPolicy]);

  const prefix = form.prefix.trim().toUpperCase();
  const width = Number(form.width);
  const next = Number(form.next);
  const errors: Record<string, string> = {};
  if (!/^([A-Z0-9 /-]*[A-Z/-])?$/.test(prefix) || prefix.length > 10) errors.prefix = 'Up to 10 letters or digits, not ending in a digit (e.g. E)';
  if (!Number.isInteger(width) || width < 1 || width > 8) errors.width = 'Between 1 and 8';
  if (!Number.isInteger(next) || next < 1 || next > 99_999_999) errors.next = 'A whole number, 1 or more';
  const valid = Object.keys(errors).length === 0;

  // The server knows which numbers are in use, so it answers for edited values too.
  const query = valid ? new URLSearchParams({ prefix, width: String(width), next: String(next) }).toString() : null;
  const [preview, setPreview] = useState<{ query: string; id: string } | null>(null);
  useEffect(() => {
    if (!query || !form.auto) return;
    const ctl = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/masters/employee-code-policy?${query}`, { signal: ctl.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((j: { nextEmpId?: string } | null) => { if (j?.nextEmpId) setPreview({ query, id: j.nextEmpId }); })
        .catch(() => {});
    }, 250);
    return () => { clearTimeout(timer); ctl.abort(); };
  }, [query, form.auto]);

  if (!saved) {
    return <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Loading…</p>;
  }

  const current = saved.empId;
  const dirty = !current.saved || form.auto !== current.auto || prefix !== current.prefix.toUpperCase() || width !== current.width || next !== current.next;
  const first = preview && preview.query === query ? preview.id : '…';

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/masters/employee-code-policy', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ empId: { auto: form.auto, prefix, width, next } }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error ?? 'Save failed');
      setSaved(body);
      setForm(formOf(body.empId));
      toast.success(body.empId.auto ? `Saved — the next employee will get ${body.empId.nextEmpId}` : 'Saved — HR types the Emp ID');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const fields: FieldDef[] = [
    { name: 'prefix', label: 'Prefix', type: 'text', maxLength: 10, placeholder: 'e.g. E', helpText: 'Saved in capitals. Blank = numbers only', disabled: !canEdit },
    { name: 'width', label: 'Number of digits', type: 'number', required: true, min: 1, max: 8, helpText: 'Zero-padded — 3 gives 001, 4 gives 0001', disabled: !canEdit },
    { name: 'next', label: 'Next number', type: 'number', required: true, min: 1, helpText: 'Numbers already used are skipped', disabled: !canEdit },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="[&_svg]:h-6 [&_svg]:w-6" style={{ color: 'var(--primary)' }}><Hash /></span>
        <h1 className="text-xl font-semibold" style={{ color: 'var(--text-primary)' }}>Employee ID</h1>
      </div>
      <p className="-mt-3 text-sm" style={{ color: 'var(--text-muted)' }}>How each new employee&apos;s {EMP_ID_LABEL} is numbered.</p>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-xl border p-6 lg:col-span-2" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
          <label className="mb-5 flex items-center gap-2.5 text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
            <Checkbox checked={form.auto} disabled={!canEdit} onChange={(checked) => setForm((f) => ({ ...f, auto: checked }))} />
            Give new employees an {EMP_ID_LABEL} automatically
          </label>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {fields.map((f) => (
              <Field
                key={f.name}
                def={f}
                value={form[f.name as 'prefix' | 'width' | 'next']}
                error={errors[f.name]}
                onChange={(v) => setForm((prev) => ({ ...prev, [f.name]: f.name === 'prefix' ? String(v).toUpperCase() : v }))}
              />
            ))}
          </div>
        </div>

        <div className="rounded-xl border p-6" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
          <h2 className="mb-1 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Next employee gets</h2>
          <p className="font-mono text-2xl font-semibold" style={{ color: form.auto && valid ? 'var(--primary)' : 'var(--text-muted)' }}>
            {!form.auto ? 'Typed by HR' : valid ? first : '—'}
          </p>
          {form.auto && dirty && valid && (
            <p className="mt-3 text-xs" style={{ color: 'var(--text-muted)' }}>
              {current.auto ? `Currently ${current.nextEmpId} — applies after you save.` : 'Applies after you save.'}
            </p>
          )}
        </div>
      </div>

      <div className="flex items-start gap-2.5 rounded-xl border p-4 text-xs" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>
        <Info className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--primary)' }} />
        <div className="space-y-1">
          <p>Used on Add Employee and when a candidate is converted from Recruitment. HR can type another {EMP_ID_LABEL}. Bulk Upload takes it from the file.</p>
          <p>Biometric punches match on the {EMP_ID_LABEL}, so enrol the person on the device with the same one. Existing {EMP_ID_LABEL}s stay as they are.</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          {saved.updatedAt ? `Last updated: ${new Date(saved.updatedAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}` : ''}
        </p>
        {canEdit && (
          <div className="flex gap-3">
            <button
              onClick={() => setForm(formOf(current))}
              disabled={saving || !dirty}
              className="rounded-lg border px-4 py-2 text-sm font-medium transition hover:opacity-80 disabled:opacity-50"
              style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
            >
              Reset
            </button>
            <button
              onClick={() => void save()}
              disabled={saving || !dirty || !valid}
              className="rounded-lg px-4 py-2 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
              style={{ backgroundColor: 'var(--primary)' }}
            >
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
