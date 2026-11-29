'use client';

import { useState, useEffect, useMemo, useRef, useCallback, type FormEvent, type ReactNode } from 'react';
import { ClipboardCheck, Info, Plus } from 'lucide-react';
import { saveError, Alert, Button, DataTable, ConfirmDialog, FormSubmitError, InfoTip, OverlayModal, PageHeader, SearchableSelect, StatusBadge, StatusFilterTabs, CodePill } from '@/components/ui';
import type { Column } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';

/**
 * Skills master — the hands-on abilities an online course can build
 * ("Skill it builds") and a training program / question can be tagged with.
 * Competencies (Competency Management) are a separate list; the Skill Matrix
 * shows both.
 */
interface Skill {
  id: number;
  code: string | null;
  name: string;
  category: string | null;
  description: string | null;
  isActive: boolean;
  practicalSignOff: boolean;
  practicalChecklistId: number | null;
  validityMonths: number | null;
  expiryAction: string | null;
}

const ACTIVE_STATUSES = ['ACTIVE', 'INACTIVE'];
const ACTIVE_TONES = { inactive: 'neutral' } as const;
const getSkillStatus = (r: Skill) => (r.isActive ? 'ACTIVE' : 'INACTIVE');

const SKILL_FILTERS: FilterDef<Skill>[] = [
  { key: 'category', label: 'Categories', get: (r) => r.category ?? '' },
];

type FormVals = Record<string, string | number | boolean | undefined>;

/** Every field the skill form edits, in form order — the labels name them in error messages, as FormModal did. */
const FIELD_LABELS: Record<string, string> = {
  code: 'Code',
  name: 'Skill Name',
  category: 'Category',
  description: 'Description',
  isActive: 'Active',
  practicalSignOff: 'Needs practical sign-off',
  practicalChecklistId: 'Practical checklist',
  validityMonths: 'Level valid for (months)',
  expiryAction: 'When it expires',
};
const FIELD_NAMES = Object.keys(FIELD_LABELS);

/** undefined, null and '' all count as "empty" when deciding whether anything changed. */
const norm = (v: unknown) => (v === undefined || v === null || v === '' ? '' : v);

const EXPIRY_OPTIONS = [
  { value: 'DROP_LEVEL', label: 'Drop one level', hint: 'The employee goes down one level until they retrain (e.g. Level 3 becomes Level 2).' },
  { value: 'FLAG', label: 'Keep the level, show as expired', hint: 'The level stays but is marked expired on the Skill Matrix.' },
] as const;

const SIGN_OFF_INFO = 'Tick for skills that must be seen done, not just answered. Example: Forklift driving — after the test, the level rises only when the supervisor ticks the practical checklist. Leave unticked if the test score is enough.';
const CHECKLIST_INFO = 'The list of tasks the supervisor watches the employee do before signing off. Example: "Checks brakes", "Lifts pallet safely". Make it first under Practical Checklists with type Practical sign-off.';
const VALIDITY_INFO = 'How long a level stays valid after it is reached. When the time is up, the rule below applies and a refresher becomes due. Leave empty if the skill does not need a refresher.';
const EXPIRY_INFO = 'Drop one level = the employee goes down one level until they retrain (e.g. Level 3 becomes Level 2). Keep the level, show as expired = the level stays but is marked expired on the Skill Matrix.';
const CATEGORY_INFO = 'A group name for related skills, used to filter the Skill Matrix and reports. Example: Welding, Machining, Safety. Leave empty if you do not group skills.';

/** On/off switch in the theme's primary colour; the knob stays on the foreground token so it reads on both tracks. */
function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className="relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors"
      style={{ backgroundColor: checked ? 'var(--primary)' : 'var(--border-strong)' }}
    >
      <span
        className="inline-block h-5 w-5 rounded-full shadow transition-transform"
        style={{ backgroundColor: 'var(--primary-foreground)', transform: `translateX(${checked ? 22 : 2}px)` }}
      />
    </button>
  );
}

/** Label (with * and ⓘ), the control, then a hint and the field's error — the same pieces ui/Field draws. */
function FieldShell({ name, label, htmlFor, required, info, hint, error, children }: {
  name: string; label: string; htmlFor?: string; required?: boolean; info?: string; hint?: ReactNode; error?: string; children: ReactNode;
}) {
  return (
    <div data-field={name} className="flex flex-col gap-1">
      <label htmlFor={htmlFor} className="form-label mb-0">
        {label}
        {required && <span className="ml-0.5 text-[var(--color-danger)]">*</span>}
        {info && <InfoTip text={info} label={`About ${label}`} />}
      </label>
      {children}
      {hint && <span className="form-hint mt-0">{hint}</span>}
      {error && <span className="form-error mt-0">{error}</span>}
    </div>
  );
}

const inputClass = (error?: string) => `form-control ${error ? 'border-[var(--color-danger)] focus:border-[var(--color-danger)]' : ''}`;
const inputStyle = (error?: string) => (error ? { boxShadow: '0 0 0 3px color-mix(in srgb, var(--color-danger) 22%, transparent)' } : undefined);

/**
 * Two-column skill editor: what the skill is on the left, its level rules
 * (practical sign-off → checklist, validity → expiry rule) on the right.
 * Behaves like FormModal: required Skill Name, server field errors under their
 * fields, and a "discard unsaved changes?" check on every close path. Mounted
 * only while open, so it seeds from `initialValues` each time.
 */
function SkillModal({ title, initialValues, categories, checklists, submitLabel, onClose, onSubmit }: {
  title: string;
  initialValues: FormVals;
  categories: string[];
  checklists: Array<{ id: number; name: string }>;
  submitLabel: string;
  onClose: () => void;
  onSubmit: (values: Record<string, string | number | boolean>) => Promise<void>;
}) {
  // Active defaults to true for whatever the caller didn't set (FormModal's defaultValue).
  const [seeded] = useState<FormVals>(() => ({ ...initialValues, isActive: initialValues.isActive ?? true }));
  const [values, setValues] = useState<FormVals>(seeded);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  const set = (name: string, v: string | number | boolean) => {
    setValues((p) => ({ ...p, [name]: v }));
    setErrors((p) => ({ ...p, [name]: '' }));
  };

  const dirty = FIELD_NAMES.some((k) => norm(values[k]) !== norm(seeded[k]));

  const requestClose = useCallback(() => {
    if (submitting) return;
    if (dirty) setConfirmDiscard(true);
    else onClose();
  }, [submitting, dirty, onClose]);

  const focusField = (name: string) =>
    formRef.current?.querySelector<HTMLElement>(`[data-field="${name}"] input, [data-field="${name}"] textarea, [data-field="${name}"] button`)?.focus();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (values.name === undefined || values.name === '') {
      setErrors({ name: `${FIELD_LABELS.name} is required` });
      focusField('name');
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      await onSubmit(values as Record<string, string | number | boolean>);
      onClose();
    } catch (err) {
      if (err instanceof FormSubmitError) {
        const onForm = FIELD_NAMES.filter((k) => err.fieldErrors[k]);
        const notOnForm = Object.keys(err.fieldErrors).filter((k) => !FIELD_NAMES.includes(k));
        setErrors((prev) => ({ ...prev, ...Object.fromEntries(onForm.map((k) => [k, `${FIELD_LABELS[k]} ${err.fieldErrors[k]}`])) }));
        setSubmitError(`Please correct: ${[...onForm.map((k) => `${FIELD_LABELS[k]} ${err.fieldErrors[k]}`), ...notOnForm.map((k) => `${k} ${err.fieldErrors[k]}`)].join('; ')}`);
        if (onForm[0]) focusField(onForm[0]);
      } else {
        setSubmitError(err instanceof Error ? err.message : 'Submission failed');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const signOff = values.practicalSignOff === true;
  const months = Number(values.validityMonths);
  const expiry = String(values.expiryAction || 'DROP_LEVEL');

  return (
    <>
      <OverlayModal
        open
        title={title}
        subtitle="What the skill is, whether a supervisor must see it done, and how long a level lasts."
        onClose={requestClose}
        size="xl"
        footer={
          <>
            <span className="mr-auto inline-flex items-center gap-2 pl-2 text-xs font-medium" style={{ color: 'var(--color-warning-text)', visibility: dirty ? 'visible' : 'hidden' }}>
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--color-warning)' }} aria-hidden />
              Unsaved changes
            </span>
            <button type="button" onClick={requestClose} className="form-btn-cancel cursor-pointer">
              Cancel
            </button>
            <button type="submit" form="skill-form" data-form-action="submit" disabled={submitting} className="form-btn-save cursor-pointer disabled:opacity-50">
              {submitting ? 'Saving...' : submitLabel}
            </button>
          </>
        }
      >
        <form id="skill-form" ref={formRef} onSubmit={submit} className="grid grid-cols-1 gap-6 pb-4 pt-1 md:grid-cols-2">
          {/* What the skill is */}
          <div className="flex flex-col gap-4">
            <FieldShell name="code" label="Code" htmlFor="skill-code" hint="Optional, up to 20 characters" error={errors.code}>
              <input
                id="skill-code"
                type="text"
                value={String(values.code ?? '')}
                onChange={(e) => set('code', e.target.value)}
                placeholder="e.g. SK-SETUP"
                autoComplete="off"
                className={`${inputClass(errors.code)} font-mono`}
                style={inputStyle(errors.code)}
              />
            </FieldShell>
            <FieldShell name="name" label="Skill Name" htmlFor="skill-name" required error={errors.name}>
              <input
                id="skill-name"
                type="text"
                value={String(values.name ?? '')}
                onChange={(e) => set('name', e.target.value)}
                placeholder="e.g. Machine Setup"
                autoComplete="off"
                className={inputClass(errors.name)}
                style={inputStyle(errors.name)}
              />
            </FieldShell>
            <FieldShell
              name="category"
              label="Category"
              htmlFor="skill-category"
              info={CATEGORY_INFO}
              hint={categories.length ? 'Pick an existing group from the list or type a new one.' : 'Optional, groups related skills'}
              error={errors.category}
            >
              <input
                id="skill-category"
                type="text"
                list="skill-category-options"
                value={String(values.category ?? '')}
                onChange={(e) => set('category', e.target.value)}
                placeholder="e.g. Production"
                autoComplete="off"
                className={inputClass(errors.category)}
                style={inputStyle(errors.category)}
              />
              <datalist id="skill-category-options">
                {categories.map((c) => <option key={c} value={c} />)}
              </datalist>
            </FieldShell>
            <FieldShell name="description" label="Description" htmlFor="skill-description" error={errors.description}>
              <textarea
                id="skill-description"
                value={String(values.description ?? '')}
                onChange={(e) => set('description', e.target.value)}
                placeholder="What a person with this skill can do"
                autoComplete="off"
                rows={4}
                className={inputClass(errors.description)}
                style={inputStyle(errors.description)}
              />
            </FieldShell>
            <div
              data-field="isActive"
              className="flex items-center justify-between gap-3 rounded-xl border px-4 py-3"
              style={{ borderColor: 'var(--border-main)' }}
            >
              <div>
                <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Active</p>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{values.isActive !== false ? 'In use' : 'Inactive'}</p>
              </div>
              <Switch checked={values.isActive !== false} onChange={(v) => set('isActive', v)} label="Active" />
            </div>
          </div>

          {/* The level rules */}
          <div className="flex flex-col gap-5">
            <div className="rounded-xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
              <div data-field="practicalSignOff" className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                    Needs practical sign-off
                    <InfoTip text={SIGN_OFF_INFO} label="About Needs practical sign-off" />
                  </p>
                  <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                    A test alone does not raise the level — the supervisor checks the employee on the shop floor first.
                  </p>
                </div>
                <Switch checked={signOff} onChange={(v) => set('practicalSignOff', v)} label="Needs practical sign-off" />
              </div>
              {errors.practicalSignOff && <span className="form-error mt-1 block">{errors.practicalSignOff}</span>}

              {signOff && (
                <div className="mt-4 border-t pt-4" style={{ borderColor: 'var(--border-main)' }}>
                  <FieldShell name="practicalChecklistId" label="Practical checklist" info={CHECKLIST_INFO} error={errors.practicalChecklistId}>
                    <SearchableSelect
                      value={values.practicalChecklistId as string | number | undefined}
                      options={[{ label: '— Choose —', value: 0 }, ...checklists.map((c) => ({ label: c.name, value: c.id }))]}
                      onChange={(v) => set('practicalChecklistId', v === '' ? '' : v)}
                      error={Boolean(errors.practicalChecklistId)}
                    />
                  </FieldShell>
                  <p className="mt-2 flex items-start gap-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                    <Info className="mt-px h-3.5 w-3.5 shrink-0" style={{ color: 'var(--color-info)' }} aria-hidden />
                    What the supervisor ticks (Assessment Setup → Practical Checklists).
                  </p>
                </div>
              )}
            </div>

            <FieldShell
              name="validityMonths"
              label="Level valid for (months)"
              htmlFor="skill-validity"
              info={VALIDITY_INFO}
              hint={months ? `After ${months} ${months === 1 ? 'month' : 'months'} the level expires and a refresher becomes due.` : 'e.g. 12 for a yearly safety refresher. Blank = never expires.'}
              error={errors.validityMonths}
            >
              <div className="relative">
                <input
                  id="skill-validity"
                  type="number"
                  min={1}
                  max={240}
                  step="any"
                  value={values.validityMonths === undefined || values.validityMonths === null ? '' : String(values.validityMonths)}
                  onChange={(e) => set('validityMonths', e.target.value === '' ? '' : Number(e.target.value))}
                  placeholder="Never expires"
                  autoComplete="off"
                  className={`${inputClass(errors.validityMonths)} pr-16`}
                  style={inputStyle(errors.validityMonths)}
                />
                <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs" style={{ color: 'var(--text-muted)' }}>
                  months
                </span>
              </div>
            </FieldShell>

            {months ? (
              <div data-field="expiryAction" className="flex flex-col gap-2">
                <span className="form-label mb-0">
                  When it expires
                  <InfoTip text={EXPIRY_INFO} label="About When it expires" />
                </span>
                <div role="radiogroup" aria-label="When it expires" className="flex flex-col gap-2">
                  {EXPIRY_OPTIONS.map((o) => {
                    const on = expiry === o.value;
                    return (
                      <label
                        key={o.value}
                        className="flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 transition-colors"
                        style={{
                          borderColor: on ? 'var(--primary)' : 'var(--border-main)',
                          backgroundColor: on ? 'var(--primary-light)' : 'var(--bg-card)',
                          boxShadow: on ? '0 0 0 1px var(--primary)' : undefined,
                        }}
                      >
                        <input
                          type="radio"
                          name="skill-expiry"
                          value={o.value}
                          checked={on}
                          onChange={() => set('expiryAction', o.value)}
                          className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer"
                          style={{ accentColor: 'var(--primary)' }}
                        />
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{o.label}</span>
                          <span className="mt-0.5 block text-xs" style={{ color: 'var(--text-muted)' }}>{o.hint}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
                {errors.expiryAction && <span className="form-error mt-0">{errors.expiryAction}</span>}
              </div>
            ) : null}
          </div>

          {submitError && (
            <div
              className="rounded-xl px-3 py-2 text-sm md:col-span-2"
              style={{ backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger-text)', border: '1px solid color-mix(in srgb, var(--color-danger) 30%, transparent)' }}
            >
              {submitError}
            </div>
          )}
        </form>
      </OverlayModal>

      <ConfirmDialog
        title="Discard unsaved changes?"
        message="You have changes in this form that haven't been saved. Close it and lose them?"
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        isOpen={confirmDiscard}
        onConfirm={onClose}
        onClose={() => setConfirmDiscard(false)}
        layer="nested"
      />
    </>
  );
}

export default function SkillsPage() {
  const [records, setRecords] = useState<Skill[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [checklists, setChecklists] = useState<Array<{ id: number; name: string }>>([]);

  const tabs = useStatusTabs(records, getSkillStatus, { statuses: ACTIVE_STATUSES, tones: ACTIVE_TONES });
  const f = useTableFilters(tabs.filtered, SKILL_FILTERS);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/skills');
        if (!res.ok) throw new Error('Failed to load skills');
        const json = await res.json();
        if (mounted) setRecords(Array.isArray(json) ? json : json.data ?? []);
      } catch (err) {
        if (mounted) setError(err instanceof Error ? err.message : 'Unknown error');
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void load();
    void fetch('/api/training-checklists').then((r) => (r.ok ? r.json() : null)).then((j) => {
      if (mounted && j) setChecklists((Array.isArray(j) ? j : j.data ?? []).map((c: { id: number; name: string }) => ({ id: c.id, name: c.name })));
    }).catch(() => {});
    return () => { mounted = false; };
  }, [refresh]);

  const categories = useMemo(
    () => [...new Set(records.map((r) => r.category).filter((c): c is string => !!c))].sort(),
    [records],
  );

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
    const payload = {
      name: String(values.name ?? '').trim(),
      code: text(values.code),
      category: text(values.category),
      description: text(values.description),
      isActive: values.isActive !== false,
      practicalSignOff: values.practicalSignOff === true,
      practicalChecklistId: values.practicalSignOff === true && Number(values.practicalChecklistId) ? Number(values.practicalChecklistId) : null,
      validityMonths: Number(values.validityMonths) || null,
      expiryAction: Number(values.validityMonths) ? String(values.expiryAction || 'DROP_LEVEL') : null,
    };
    const url = editingId ? `/api/skills/${editingId}` : '/api/skills';
    const res = await fetch(url, {
      method: editingId ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw saveError(await res.json().catch(() => null), 'Save failed');
    setRefresh((n) => n + 1);
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/skills/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      setError((await res.json().catch(() => null))?.error ?? 'Delete failed');
      return;
    }
    setRefresh((n) => n + 1);
  };

  const checklistName = (id: number | null) => (id ? checklists.find((c) => c.id === id)?.name : undefined);
  const editing = editingId ? records.find((r) => r.id === editingId) : undefined;

  const columns: Column<Skill>[] = [
    { key: 'code', label: 'Code', sortable: true, render: (r) => <CodePill value={r.code} /> },
    {
      key: 'name', label: 'Skill', sortable: true,
      render: (r) => (
        <div className="min-w-0 max-w-xs">
          <p className="font-semibold" style={{ color: 'var(--text-primary)' }}>{r.name}</p>
          {r.description && <p className="truncate text-xs" style={{ color: 'var(--text-muted)' }} title={r.description}>{r.description}</p>}
        </div>
      ),
    },
    {
      key: 'category', label: 'Category', sortable: true,
      render: (r) => r.category ? (
        <span className="inline-flex whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>
          {r.category}
        </span>
      ) : '—',
    },
    {
      key: 'practicalSignOff', label: 'Practical sign-off',
      render: (r) => r.practicalSignOff ? (
        <div className="flex flex-col items-start gap-0.5">
          <StatusBadge tone="accent">
            <ClipboardCheck className="h-3 w-3" aria-hidden />
            Yes
          </StatusBadge>
          {checklistName(r.practicalChecklistId)
            ? <span className="max-w-[12rem] truncate text-[11px]" style={{ color: 'var(--text-muted)' }} title={checklistName(r.practicalChecklistId)}>{checklistName(r.practicalChecklistId)}</span>
            : !r.practicalChecklistId && <span className="text-[11px]" style={{ color: 'var(--color-warning-text)' }}>No checklist picked</span>}
        </div>
      ) : (
        <span className="text-xs" style={{ color: 'var(--text-muted)' }}>No</span>
      ),
    },
    {
      key: 'validityMonths', label: 'Valid for', sortable: true,
      render: (r) => r.validityMonths
        ? <span className="whitespace-nowrap tabular-nums" style={{ color: 'var(--text-primary)' }}>{r.validityMonths} {r.validityMonths === 1 ? 'month' : 'months'}</span>
        : <span className="whitespace-nowrap text-xs" style={{ color: 'var(--text-muted)' }}>No expiry</span>,
    },
    {
      key: 'expiryAction', label: 'When it expires',
      render: (r) => r.validityMonths
        ? <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>{r.expiryAction === 'FLAG' ? 'Keep the level, show as expired' : 'Drop one level'}</span>
        : <span style={{ color: 'var(--text-muted)' }}>—</span>,
    },
    {
      key: 'isActive', label: 'Status',
      render: (r) => <StatusBadge tone={r.isActive ? 'success' : 'neutral'} dot>{r.isActive ? 'Active' : 'Inactive'}</StatusBadge>,
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Masters · Learning"
        title="Skills"
        description="The skills your roles need. For each one: does it need a practical sign-off on the shop floor, and how long does a level last before a refresher is due."
        actions={
          <Button
            variant="primary"
            leftIcon={<Plus className="h-4 w-4" aria-hidden />}
            onClick={() => { setEditingId(null); setInitialValues({ isActive: true }); setModalOpen(true); }}
          >
            Add skill
          </Button>
        }
      />

      {error && <Alert tone="danger">{error}</Alert>}

      <StatusFilterTabs tabs={tabs} />
      <DataTable
        variant="card"
        clientPaging
        columns={columns}
        data={f.filtered}
        loading={loading}
        filters={f.controls}
        actionStyle="icon"
        searchPlaceholder="Search skills..."
        emptyMessage={tabs.value ? `No ${tabs.value.toLowerCase()} skills.` : 'No skills yet. Add one with Add skill.'}
        onEdit={(r) => {
          setEditingId(r.id);
          setInitialValues({
            name: r.name,
            code: r.code ?? '',
            category: r.category ?? '',
            description: r.description ?? '',
            isActive: r.isActive,
            practicalSignOff: r.practicalSignOff,
            practicalChecklistId: r.practicalChecklistId ?? 0,
            validityMonths: r.validityMonths ?? '',
            expiryAction: r.expiryAction ?? 'DROP_LEVEL',
          });
          setModalOpen(true);
        }}
        onDelete={(r) => setDeleteId(r.id)}
      />

      {modalOpen && (
        <SkillModal
          title={editingId ? `Edit skill — ${editing?.name ?? ''}${editing?.code ? ` (${editing.code})` : ''}` : 'Add skill'}
          initialValues={initialValues}
          categories={categories}
          checklists={checklists}
          submitLabel={editingId ? 'Save changes' : 'Create skill'}
          onClose={() => setModalOpen(false)}
          onSubmit={handleSubmit}
        />
      )}

      <ConfirmDialog
        title="Delete Skill"
        message="Remove this skill? Courses and programs already linked to it keep their link, but it will no longer appear in pick lists."
        isOpen={deleteId !== null}
        onConfirm={() => deleteId && handleDelete(deleteId)}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}
