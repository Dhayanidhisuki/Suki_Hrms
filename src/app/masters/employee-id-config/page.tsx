/**
 * Employee ID (Reference Code) numbering — the company's EmployeeCodePolicy.
 *
 * Every new employee gets an automatic Reference Code `<prefix><number>`
 * (e.g. DEMO037) from this policy — Add Employee and Bulk Upload allocate it
 * on save. The company-issued "Employee Code" on the employee form is a
 * separate, typed-in field and is not set here.
 *
 * API: GET/PUT /api/masters/employee-code-policy (prefix, width, nextSequence).
 * The next number can only move forward — a number is never reused.
 */

'use client';

import { useCallback, useEffect, useState } from 'react';
import { Hash, Info } from 'lucide-react';
import { Field, useToast, type FieldDef } from '@/components/ui';
import { useMastersPermissions } from '@/hooks/useMastersPermissions';

interface Policy {
  prefix: string;
  width: number;
  nextSequence: number;
  nextCode: string;
  updatedAt?: string;
}

type Form = { prefix: string; width: number | string; nextSequence: number | string };

const format = (prefix: string, width: number, n: number) => `${prefix.toUpperCase()}${String(n).padStart(width, '0')}`;

export default function EmployeeIdConfigPage() {
  const toast = useToast();
  const { masters } = useMastersPermissions();
  const canEdit = masters?.org ?? false;
  const [saved, setSaved] = useState<Policy | null>(null);
  const [form, setForm] = useState<Form>({ prefix: '', width: 3, nextSequence: 1 });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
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
          setForm({ prefix: p.prefix, width: p.width, nextSequence: p.nextSequence });
          setErrors({});
        })
        .catch(() => toast.error('Failed to load the employee ID settings'))
        .finally(() => setLoading(false)),
    [toast]
  );
  const load = () => void fetchPolicy();

  useEffect(() => {
    void fetchPolicy();
  }, [fetchPolicy]);

  const width = Number(form.width);
  const next = Number(form.nextSequence);
  const validate = (): Record<string, string> => {
    const e: Record<string, string> = {};
    if (!/^[A-Za-z]{1,5}$/.test(form.prefix.trim())) e.prefix = '1–5 letters only (e.g. EMP)';
    if (!Number.isInteger(width) || width < 1 || width > 8) e.width = 'Between 1 and 8';
    if (!Number.isInteger(next) || next < 1) e.nextSequence = 'A whole number, 1 or more';
    else if (saved && next < saved.nextSequence) e.nextSequence = `Cannot go below ${saved.nextSequence} — numbers are never reused`;
    return e;
  };
  const liveErrors = validate();
  const valid = Object.keys(liveErrors).length === 0;
  const preview = valid ? [0, 1, 2].map((i) => format(form.prefix.trim(), width, next + i)) : [];
  const dirty = !!saved && (form.prefix.trim().toUpperCase() !== saved.prefix || width !== saved.width || next !== saved.nextSequence);

  const save = async () => {
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    try {
      const res = await fetch('/api/masters/employee-code-policy', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefix: form.prefix.trim(), width, nextSequence: next }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error ?? 'Save failed');
      setSaved(body);
      setForm({ prefix: body.prefix, width: body.width, nextSequence: body.nextSequence });
      toast.success(`Saved — the next employee will get ${body.nextCode}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const fields: FieldDef[] = [
    { name: 'prefix', label: 'Prefix', type: 'text', required: true, maxLength: 5, placeholder: 'e.g. EMP', helpText: 'Letters only, saved in capitals', disabled: !canEdit },
    { name: 'width', label: 'Number of digits', type: 'number', required: true, min: 1, max: 8, helpText: 'Zero-padded — 3 gives 001, 4 gives 0001', disabled: !canEdit },
    { name: 'nextSequence', label: 'Next number', type: 'number', required: true, min: saved?.nextSequence ?? 1, helpText: 'Can be moved forward, never back', disabled: !canEdit },
  ];

  if (loading && !saved) {
    return <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Loading…</p>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="[&_svg]:h-6 [&_svg]:w-6" style={{ color: 'var(--primary)' }}><Hash /></span>
        <h1 className="text-xl font-semibold" style={{ color: 'var(--text-primary)' }}>Employee ID</h1>
      </div>
      <p className="-mt-3 text-sm" style={{ color: 'var(--text-muted)' }}>
        How each new employee&apos;s automatic Reference Code is numbered. Add Employee and Bulk Upload assign it on save.
      </p>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-xl border p-6 lg:col-span-2" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
          <h2 className="mb-4 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Reference Code format</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {fields.map((f) => (
              <Field
                key={f.name}
                def={f}
                value={form[f.name as keyof Form]}
                error={errors[f.name]}
                onChange={(v) => {
                  setForm((prev) => ({ ...prev, [f.name]: f.name === 'prefix' ? String(v).toUpperCase() : v }));
                  setErrors((prev) => ({ ...prev, [f.name]: '' }));
                }}
              />
            ))}
          </div>
        </div>

        <div className="rounded-xl border p-6" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
          <h2 className="mb-1 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Next employee gets</h2>
          <p className="font-mono text-2xl font-semibold" style={{ color: valid ? 'var(--primary)' : 'var(--text-muted)' }}>
            {valid ? preview[0] : '—'}
          </p>
          {valid && (
            <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>then {preview[1]}, {preview[2]} …</p>
          )}
          {dirty && valid && saved && (
            <p className="mt-3 text-xs" style={{ color: 'var(--text-muted)' }}>Currently {saved.nextCode} — applies after you save.</p>
          )}
          {!valid && <p className="mt-1 text-xs" style={{ color: 'var(--color-danger)' }}>{Object.values(liveErrors)[0]}</p>}
        </div>
      </div>

      <div className="flex items-start gap-2.5 rounded-xl border p-4 text-xs" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>
        <Info className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--primary)' }} />
        <div className="space-y-1">
          <p>Changes apply only to employees added from now on — existing Reference Codes stay as they are.</p>
          <p>
            The <strong>Employee Code</strong> on the employee form is the company&apos;s own number (used for biometric
            punch matching, payslips and letters). It is typed in per employee and is not set here.
          </p>
          <p>Employees created from Recruitment use their own REF0001… series.</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          {saved?.updatedAt ? `Last updated: ${new Date(saved.updatedAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}` : ''}
        </p>
        {canEdit && (
          <div className="flex gap-3">
            <button
              onClick={load}
              disabled={saving || !dirty}
              className="rounded-lg border px-4 py-2 text-sm font-medium transition hover:opacity-80 disabled:opacity-50"
              style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
            >
              Reset
            </button>
            <button
              onClick={() => void save()}
              disabled={saving || !dirty}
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
