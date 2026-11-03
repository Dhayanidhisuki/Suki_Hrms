/**
 * ESS profile editor building blocks — a definition-driven form section (one
 * record, one Save) and a records section (list + inline add/edit/remove).
 * Both render read-only when `editable` is false (HR has the self-edit switch
 * off), so the page shows one layout either way.
 */

'use client';

import { useState } from 'react';
import { Alert, Button, Checkbox, ConfirmDialog, SectionCard, useToast } from '@/components/ui';
import DateInput from '@/components/ui/DateInput';

export interface FieldSpec {
  name: string;
  label: string;
  type?: 'text' | 'email' | 'date' | 'number' | 'select' | 'checkbox';
  options?: string[];
  required?: boolean;
  maxLength?: number;
  placeholder?: string;
  /** Upper-case what the user types (PAN, IFSC). */
  upper?: boolean;
  /**
   * The value is never shown in full: `data[maskedFrom]` is displayed instead
   * and a blank input means "keep the stored value".
   */
  maskedFrom?: string;
  /** Extra check run on the trimmed value (after the required check). */
  validate?: (value: string) => string | null;
}

type Values = Record<string, string | boolean>;
type Errors = Record<string, string>;

export class SaveError extends Error {
  fieldErrors: Errors;
  constructor(message: string, fieldErrors: Errors = {}) {
    super(message);
    this.fieldErrors = fieldErrors;
  }
}

/** JSON request that throws SaveError carrying any per-field messages from a 400. */
export async function essSend(url: string, method: 'POST' | 'PUT' | 'DELETE', body?: unknown): Promise<void> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.ok) return;
  const j = await res.json().catch(() => ({}));
  const fe: Errors = {};
  const raw = (j.details?.fieldErrors ?? {}) as Record<string, string[]>;
  for (const [k, v] of Object.entries(raw)) if (v?.[0]) fe[k] = v[0];
  const first = Object.values(fe)[0];
  throw new SaveError(first ?? j.error ?? 'Failed to save', fe);
}

const isDate = (t?: string) => t === 'date';

function initialValues(fields: FieldSpec[], data: Record<string, unknown> | null | undefined): Values {
  const out: Values = {};
  for (const f of fields) {
    const v = f.maskedFrom ? '' : data?.[f.name];
    if (f.type === 'checkbox') out[f.name] = v === true;
    else if (v === null || v === undefined) out[f.name] = '';
    else out[f.name] = isDate(f.type) ? String(v).slice(0, 10) : String(v);
  }
  return out;
}

function toPayload(fields: FieldSpec[], values: Values): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    const v = values[f.name];
    if (f.type === 'checkbox') out[f.name] = v === true;
    else {
      const s = String(v ?? '').trim();
      // Masked fields send '' as "keep what is stored".
      if (f.maskedFrom) out[f.name] = s;
      else if (s === '') out[f.name] = null;
      else out[f.name] = f.type === 'number' ? Number(s) : s;
    }
  }
  return out;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateValues(fields: FieldSpec[], values: Values): Errors {
  const errors: Errors = {};
  for (const f of fields) {
    if (f.type === 'checkbox') continue;
    const s = String(values[f.name] ?? '').trim();
    if (f.required && !s) errors[f.name] = `${f.label} is required`;
    else if (s && f.type === 'email' && !EMAIL_RE.test(s)) errors[f.name] = 'Enter a valid email address';
    else if (s && f.type === 'number' && Number.isNaN(Number(s))) errors[f.name] = 'Enter a number';
    else if (s && f.validate) {
      const msg = f.validate(s);
      if (msg) errors[f.name] = msg;
    }
  }
  return errors;
}

function display(f: FieldSpec, data: Record<string, unknown> | null | undefined): string {
  const v = f.maskedFrom ? data?.[f.maskedFrom] : data?.[f.name];
  if (f.type === 'checkbox') return v === true ? 'Yes' : 'No';
  if (v === null || v === undefined || v === '') return '—';
  if (isDate(f.type)) return new Date(String(v)).toLocaleDateString('en-IN', { timeZone: 'UTC' });
  return String(v);
}

function ReadOnlyGrid({ fields, data }: { fields: FieldSpec[]; data: Record<string, unknown> | null | undefined }) {
  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
      {fields.map((f) => (
        <div key={f.name}>
          <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{f.label}</div>
          <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{display(f, data)}</div>
        </div>
      ))}
    </div>
  );
}

function Inputs({
  fields, values, errors, data, onChange,
}: {
  fields: FieldSpec[];
  values: Values;
  errors: Errors;
  data?: Record<string, unknown> | null;
  onChange: (name: string, v: string | boolean) => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {fields.map((f) => {
        const err = errors[f.name];
        if (f.type === 'checkbox') {
          return (
            <div key={f.name} className="flex items-center pt-5">
              <Checkbox checked={values[f.name] === true} onChange={(c) => onChange(f.name, c)} label={f.label} />
            </div>
          );
        }
        const current = f.maskedFrom ? (data?.[f.maskedFrom] as string | null | undefined) : null;
        const val = String(values[f.name] ?? '');
        const opts = f.options && val && !f.options.includes(val) ? [val, ...f.options] : f.options;
        return (
          <label key={f.name} className="block">
            <span className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              {f.label}{f.required ? ' *' : ''}
            </span>
            {f.type === 'select' ? (
              <select className="form-control" value={val} onChange={(e) => onChange(f.name, e.target.value)}>
                <option value="">Select…</option>
                {opts?.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            ) : f.type === 'date' ? (
              <DateInput
                value={val}
                placeholder={current ? `Current: ${current}` : f.placeholder}
                onChange={(e) => onChange(f.name, e.target.value)}
              />
            ) : (
              <input
                className="form-control"
                type={f.type === 'email' ? 'email' : 'text'}
                inputMode={f.type === 'number' ? 'decimal' : undefined}
                maxLength={f.maxLength}
                value={val}
                placeholder={current ? `Current: ${current} — leave blank to keep` : f.placeholder}
                onChange={(e) => onChange(f.name, f.upper ? e.target.value.toUpperCase() : e.target.value)}
              />
            )}
            {err && <span className="mt-1 block text-xs" style={{ color: 'var(--color-danger)' }}>{err}</span>}
          </label>
        );
      })}
    </div>
  );
}

interface FormSectionProps {
  title: string;
  description?: string;
  fields: FieldSpec[];
  data: Record<string, unknown> | null | undefined;
  editable: boolean;
  /** Called with the typed payload; throw SaveError to surface field errors. */
  onSave: (payload: Record<string, unknown>) => Promise<void>;
  saveLabel?: string;
  /** Extra note shown above the form while editing (e.g. HR review warning). */
  editNote?: string;
}

/** Mount with a `key` that changes after each reload so the form re-seeds from server data. */
export function FormSection({ title, description, fields, data, editable, onSave, saveLabel = 'Save', editNote }: FormSectionProps) {
  const toast = useToast();
  const [values, setValues] = useState<Values>(() => initialValues(fields, data));
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const found = validateValues(fields, values);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      toast.warning('Please fix the highlighted fields');
      return;
    }
    setSaving(true);
    try {
      await onSave(toPayload(fields, values));
      toast.success(`${title} saved.`);
    } catch (err) {
      if (err instanceof SaveError) setErrors(err.fieldErrors);
      toast.error(err instanceof Error ? err.message : 'Failed to save');
    } finally {
      setSaving(false);
    }
  }

  return (
    <SectionCard title={title} description={description}>
      {!editable ? (
        <ReadOnlyGrid fields={fields} data={data} />
      ) : (
        <form onSubmit={submit} noValidate>
          {editNote && <div className="mb-3"><Alert tone="info">{editNote}</Alert></div>}
          <Inputs
            fields={fields}
            values={values}
            errors={errors}
            data={data}
            onChange={(n, v) => setValues((prev) => ({ ...prev, [n]: v }))}
          />
          <div className="mt-4">
            <Button type="submit" variant="primary" loading={saving}>{saving ? 'Saving…' : saveLabel}</Button>
          </div>
        </form>
      )}
    </SectionCard>
  );
}

export interface RecordColumn {
  label: string;
  render: (row: Record<string, unknown>) => string;
}

interface RecordsSectionProps {
  kind: string;
  title: string;
  singular: string;
  fields: FieldSpec[];
  columns: RecordColumn[];
  rows: Record<string, unknown>[];
  editable: boolean;
  labelOf: (row: Record<string, unknown>) => string;
  onChanged: () => Promise<void>;
}

export function RecordsSection({ kind, title, singular, fields, columns, rows, editable, labelOf, onChanged }: RecordsSectionProps) {
  const toast = useToast();
  const base = `/api/ess/my-profile/records/${kind}`;
  // null = form closed; 0 = adding; otherwise the id being edited.
  const [formFor, setFormFor] = useState<number | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [values, setValues] = useState<Values>({});
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState<Record<string, unknown> | null>(null);

  function open(row?: Record<string, unknown>) {
    setValues(initialValues(fields, row ?? null));
    setErrors({});
    setFormFor(row ? (row.id as number) : 0);
    setFormKey((k) => k + 1);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const found = validateValues(fields, values);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      toast.warning('Please fix the highlighted fields');
      return;
    }
    setSaving(true);
    try {
      const adding = formFor === 0;
      await essSend(adding ? base : `${base}/${formFor}`, adding ? 'POST' : 'PUT', toPayload(fields, values));
      toast.success(adding ? `${singular} added.` : `${singular} updated.`);
      setFormFor(null);
      await onChanged();
    } catch (err) {
      if (err instanceof SaveError) setErrors(err.fieldErrors);
      toast.error(err instanceof Error ? err.message : 'Failed to save');
    } finally {
      setSaving(false);
    }
  }

  async function remove(row: Record<string, unknown>) {
    try {
      await essSend(`${base}/${row.id}`, 'DELETE');
      toast.success(`${singular} removed.`);
      await onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to remove');
    }
  }

  return (
    <SectionCard
      title={title}
      count={rows.length}
      actions={editable && formFor === null ? <Button variant="primary" size="sm" onClick={() => open()}>Add {singular}</Button> : undefined}
    >
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
              {columns.map((c) => (
                <th key={c.label} className="px-3 py-2.5 text-left text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>{c.label}</th>
              ))}
              {editable && <th className="px-3 py-2.5" />}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={columns.length + 1} className="px-3 py-6 text-center" style={{ color: 'var(--text-muted)' }}>Nothing added yet.</td></tr>
            )}
            {rows.map((row, i) => (
              <tr key={String(row.id)} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : 'transparent' }}>
                {columns.map((c) => (
                  <td key={c.label} className="px-3 py-2" style={{ color: 'var(--text-secondary)' }}>{c.render(row) || '—'}</td>
                ))}
                {editable && (
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    <Button variant="ghost" size="xs" onClick={() => open(row)}>Edit</Button>
                    <Button variant="ghost" size="xs" onClick={() => setRemoving(row)} style={{ color: 'var(--color-danger)' }}>Remove</Button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editable && formFor !== null && (
        <form key={formKey} onSubmit={submit} noValidate className="mt-4 border-t pt-4" style={{ borderColor: 'var(--border-main)' }}>
          <Inputs
            fields={fields}
            values={values}
            errors={errors}
            onChange={(n, v) => setValues((prev) => ({ ...prev, [n]: v }))}
          />
          <div className="mt-4 flex gap-2">
            <Button type="submit" variant="primary" loading={saving}>{formFor === 0 ? `Add ${singular}` : 'Save changes'}</Button>
            <Button type="button" variant="secondary" onClick={() => setFormFor(null)}>Cancel</Button>
          </div>
        </form>
      )}

      <ConfirmDialog
        isOpen={removing !== null}
        title={`Remove ${singular}`}
        message={removing ? `Remove "${labelOf(removing)}" from your profile?` : ''}
        confirmLabel="Remove"
        onConfirm={() => { if (removing) void remove(removing); }}
        onClose={() => setRemoving(null)}
      />
    </SectionCard>
  );
}
