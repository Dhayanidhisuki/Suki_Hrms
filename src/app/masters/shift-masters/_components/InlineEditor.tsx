'use client';

/**
 * Masters redesign (2026-11-28) — the list-left + editor-middle + plain-words
 * layout for Shift Master, Rotation Plans and OT Plans.
 *
 * Look and layout only. The editor is FormModal moved onto the page: it seeds
 * its values the same way (initialValues, then each field's defaultValue for
 * anything not set), checks the same required fields, and hands the same
 * values object to the page's own save handler. Fields the page never shows
 * (e.g. a shift's nightAllowanceFromHour) ride along untouched in `values`,
 * exactly as they did in the modal. Native min/max checks still run because
 * every step stays in the form — a hidden step is only display:none.
 */

import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Check, Search } from 'lucide-react';
import { Field, ConfirmDialog, StatusPillTabs, FormSubmitError, type FieldDef, type FieldValue } from '@/components/ui';
import { PAGE_SIZE_OPTIONS } from '@/hooks/usePageSize';
import { WithSide } from '@/components/masters-ui/SideCards';
import { ChoiceCards } from '@/components/leave-policy/controls';

type Values = Record<string, FieldValue | undefined>;
type Narrow = Record<string, string | number | boolean | undefined>;
const narrow = (v: Values) => v as Narrow;

const card = { borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' } as const;

/** Same seeding as FormModal: initialValues, then defaultValue for anything still undefined, then computed fields. */
function seedValues(fields: FieldDef[], initialValues: Values): Values {
  let seeded = initialValues;
  for (const f of fields) {
    if (f.defaultValue !== undefined && seeded[f.name] === undefined) seeded = { ...seeded, [f.name]: f.defaultValue };
  }
  return applyComputed(fields, seeded);
}

function applyComputed(fields: FieldDef[], v: Values): Values {
  let next = v;
  for (const f of fields) {
    if (!f.compute) continue;
    const computed = f.compute(narrow(next));
    if (next[f.name] !== computed) next = { ...next, [f.name]: computed };
  }
  return next;
}

/** Same "is this empty" test FormModal uses for its unsaved-changes check. */
const normalize = (v: FieldValue | undefined) => (v === undefined || v === null || v === '' ? '' : typeof v === 'object' ? JSON.stringify(v) : v);

// ─── View switch ─────────────────────────────────────────────────────────

export type ListView = 'cards' | 'table';

export function ViewSwitch({ value, onChange, first = 'Cards' }: { value: ListView; onChange: (v: ListView) => void; first?: string }) {
  const opts: { v: ListView; label: string }[] = [
    { v: 'cards', label: first },
    { v: 'table', label: 'Table' },
  ];
  return (
    <div className="inline-flex overflow-hidden rounded-lg border" style={{ borderColor: 'var(--border-main)' }} role="group" aria-label="View">
      {opts.map((o) => {
        const on = o.v === value;
        return (
          <button
            key={o.v}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(o.v)}
            className="px-3 py-1.5 text-xs font-medium"
            style={on ? { backgroundColor: 'var(--primary-light)', color: 'var(--primary)' } : { backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)' }}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

// ─── Left list ───────────────────────────────────────────────────────────

export interface ListItem {
  id: number;
  code: string;
  name: string;
  meta: string;
  inactive?: boolean;
  /** `rich` cards only: a line under the card, e.g. "In 1 rotation plan". */
  foot?: ReactNode;
}

type StatusValue = '' | 'active' | 'inactive';

/** One record as a full card (code + status, name, timing, foot line) — the `rich` list look. */
function RichCard({ r, on, onPick }: { r: ListItem; on: boolean; onPick: (id: number) => void }) {
  return (
    <button
      type="button"
      onClick={() => onPick(r.id)}
      aria-current={on ? 'true' : undefined}
      className="flex w-[230px] flex-none flex-col gap-2 rounded-xl border p-3 text-left transition-shadow hover:shadow-sm lg:w-full"
      style={on ? { borderColor: 'var(--primary-subtle)', backgroundColor: 'var(--primary-light)' } : { borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}
    >
      <span className="flex items-center justify-between gap-2">
        <span
          className="truncate rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold"
          style={on ? { backgroundColor: 'var(--primary)', color: 'var(--primary-foreground, #fff)' } : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
        >
          {r.code || 'New'}
        </span>
        <span
          className="flex-none rounded-full px-2 py-0.5 text-[11px] font-semibold"
          style={r.inactive ? { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' } : { backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success-text)' }}
        >
          {r.inactive ? 'Inactive' : 'Active'}
        </span>
      </span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{r.name}</span>
        <span className="mt-0.5 block truncate font-mono text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>{r.meta}</span>
      </span>
      {r.foot && (
        <span className="flex items-center justify-between gap-2 border-t pt-1.5 text-xs" style={{ borderColor: on ? 'var(--primary-subtle)' : 'var(--border-main)', color: 'var(--text-muted)' }}>
          {r.foot}
        </span>
      )}
    </button>
  );
}

/** Search, Active/Inactive pills, the records as cards, and the same server paging as the table. */
export function ListPanel({
  items,
  selectedId,
  onPick,
  onAdd,
  addLabel,
  search,
  onSearch,
  status,
  onStatus,
  idPrefix,
  loading,
  page,
  total,
  limit,
  pageSize,
  onPage,
  onPageSize,
  rich = false,
  searchPlaceholder = 'Search',
}: {
  /** Full cards (code + status, name, timing, foot line) instead of compact rows. */
  rich?: boolean;
  searchPlaceholder?: string;
  items: ListItem[];
  selectedId: number | 'new' | null;
  onPick: (id: number) => void;
  onAdd: () => void;
  addLabel: string;
  search: string;
  onSearch: (v: string) => void;
  status: StatusValue;
  onStatus: (v: StatusValue) => void;
  idPrefix: string;
  loading: boolean;
  page: number;
  total: number;
  limit: number;
  pageSize: number;
  onPage: (p: number) => void;
  onPageSize: (n: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(total / Math.max(1, limit)));
  return (
    <div className={`min-w-0 rounded-2xl border lg:self-start ${rich ? 'space-y-3 p-3' : 'space-y-2 p-2'}`} style={card}>
      {rich ? (
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} aria-hidden />
          <input
            type="search"
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="form-control h-9 pl-9 text-sm"
          />
        </div>
      ) : (
        <input
          type="search"
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          placeholder={searchPlaceholder}
          aria-label="Search"
          className="form-control h-9 text-sm"
        />
      )}
      <StatusPillTabs
        size="sm"
        items={[
          { value: '', label: 'All' },
          { value: 'active', label: 'Active', tone: 'success' },
          { value: 'inactive', label: 'Inactive', tone: 'neutral' },
        ]}
        value={status}
        onChange={(v) => onStatus(v as StatusValue)}
        idPrefix={idPrefix}
      />
      <div className={`flex overflow-x-auto lg:block ${rich ? 'gap-2 lg:space-y-2' : 'gap-1.5 lg:space-y-1'}`}>
        {loading && items.length === 0 && <div className="p-3 text-sm" style={{ color: 'var(--text-muted)' }}>Loading…</div>}
        {!loading && items.length === 0 && <div className="p-3 text-sm" style={{ color: 'var(--text-muted)' }}>{search || status ? 'Nothing matches.' : 'None yet.'}</div>}
        {items.map((r) => {
          const on = r.id === selectedId;
          if (rich) return <RichCard key={r.id} r={r} on={on} onPick={onPick} />;
          return (
            <button
              key={r.id}
              type="button"
              onClick={() => onPick(r.id)}
              className="flex max-w-[260px] flex-none items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left lg:w-full lg:max-w-none"
              style={{ borderColor: on ? 'var(--primary-subtle)' : 'transparent', backgroundColor: on ? 'var(--primary-light)' : 'transparent', opacity: r.inactive ? 0.55 : 1 }}
            >
              <CodeChip code={r.code} on={on} />
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{r.name}</span>
                <span className="block truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {r.meta}
                  {r.inactive ? ' · inactive' : ''}
                </span>
              </span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={onAdd}
          className="flex-none whitespace-nowrap rounded-xl border border-dashed px-3 py-2 text-sm lg:mt-1 lg:w-full"
          style={{ borderColor: 'var(--border-main)', color: 'var(--primary)', backgroundColor: selectedId === 'new' ? 'var(--primary-light)' : 'transparent' }}
        >
          {addLabel}
        </button>
      </div>
      {total > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-1 pt-2 text-[11px]" style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}>
          <span>
            {Math.min((page - 1) * limit + 1, total)}–{Math.min(page * limit, total)} of {total.toLocaleString('en-IN')}
          </span>
          <span className="flex items-center gap-1">
            <button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)} className="rounded border px-1.5 py-0.5 disabled:opacity-40" style={{ borderColor: 'var(--border-main)' }} aria-label="Previous page">‹</button>
            <button type="button" disabled={page >= totalPages} onClick={() => onPage(page + 1)} className="rounded border px-1.5 py-0.5 disabled:opacity-40" style={{ borderColor: 'var(--border-main)' }} aria-label="Next page">›</button>
            <select
              value={pageSize}
              onChange={(e) => onPageSize(Number(e.target.value))}
              aria-label="Rows per page"
              className="rounded border bg-transparent px-1 py-0.5"
              style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}
            >
              {Array.from(new Set<number>([...PAGE_SIZE_OPTIONS, pageSize].filter((n) => n > 0))).sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n}</option>)}
              <option value={0}>All</option>
            </select>
          </span>
        </div>
      )}
    </div>
  );
}

export function CodeChip({ code, on = true }: { code: string; on?: boolean }) {
  return (
    <span
      className="grid h-9 min-w-11 flex-none place-items-center rounded-lg px-1.5 text-[10px] font-semibold"
      style={on ? { backgroundColor: 'var(--primary)', color: '#fff' } : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
    >
      {(code || 'New').slice(0, 8)}
    </span>
  );
}

// ─── Selection (which card the editor shows) ─────────────────────────────

/**
 * Which record the editor shows. Defaults to the first card; after an Add it
 * follows the new record by name once the list reloads. Picking another card
 * with unsaved edits asks first, like closing the old modal did.
 */
export function useCardSelection<T extends { id: number; name: string }>(records: T[]) {
  const [selId, setSelId] = useState<number | 'new' | null>(null);
  const [pendingName, setPendingName] = useState<string | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<{ t: number | 'new' | null } | null>(null);
  const dirty = useRef(false);

  const justAdded = pendingName ? records.filter((r) => r.name === pendingName).sort((a, b) => b.id - a.id)[0] : undefined;
  const isNew = selId === 'new';
  const sel: T | null = isNew ? null : (records.find((r) => r.id === selId) ?? justAdded ?? records[0] ?? null);

  const apply = (t: number | 'new' | null) => {
    dirty.current = false;
    setSelId(t);
    setPendingName(null);
  };
  const pick = (t: number | 'new' | null) => {
    if (dirty.current) setConfirmTarget({ t });
    else apply(t);
  };
  const setDirty = (d: boolean) => {
    dirty.current = d;
  };
  const savedNew = (name: string) => {
    dirty.current = false;
    setPendingName(name);
    setSelId(null);
  };

  const confirmDialog = (
    <ConfirmDialog
      title="Discard unsaved changes?"
      message="You have changes that haven't been saved. Leave them and open the other one?"
      confirmLabel="Discard"
      cancelLabel="Keep editing"
      isOpen={confirmTarget !== null}
      onConfirm={() => confirmTarget && apply(confirmTarget.t)}
      onClose={() => setConfirmTarget(null)}
    />
  );

  return { sel, isNew, selectedId: isNew ? ('new' as const) : (sel?.id ?? null), pick, setDirty, savedNew, confirmDialog };
}

// ─── Editor ──────────────────────────────────────────────────────────────

export interface FieldOpts {
  label?: string;
  help?: string;
  unit?: string;
  prefix?: string;
  placeholder?: string;
  full?: boolean;
}

export interface FormCtx {
  values: Values;
  set: (name: string, v: FieldValue) => void;
  /** One field from the page's own field list, by name — same input, same checks. */
  field: (name: string, o?: FieldOpts) => ReactNode;
  /** A select from the field list drawn as choice cards (same saved values). */
  choice: (name: string, hints?: Record<string, string>, labels?: Record<string, string>) => ReactNode;
  def: (name: string) => FieldDef | undefined;
  errors: Record<string, string>;
  /** Something on the form differs from what it opened with (or last saved). */
  dirty: boolean;
}

export interface EditorStep {
  k: string;
  label: string;
  /** Field names on this step — a failed check jumps here. */
  fields: string[];
  render: (c: FormCtx) => ReactNode;
  /** `guided` only: the small line under the step name, e.g. "Required" / "Optional". */
  note?: string;
  /** `guided` only: the step is filled in — its circle shows a tick. */
  done?: (values: Values) => boolean;
}

export function Section({ title, why, children }: { title: string; why?: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</h3>
      {why && <p className="mb-4 text-xs" style={{ color: 'var(--text-muted)' }}>{why}</p>}
      {children}
    </div>
  );
}

export const grid2 = 'grid grid-cols-1 gap-4 sm:grid-cols-2';

/** A number field with its unit beside it; the input keeps the field's own min/max/step/required. */
function UnitNumber({ def, value, error, onChange, unit, prefix }: { def: FieldDef; value: FieldValue | undefined; error?: string; onChange: (v: string | number) => void; unit?: string; prefix?: string }) {
  const side = { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' };
  return (
    <div className="flex flex-col gap-1">
      <label className="form-label mb-0">
        {def.label}
        {def.required && <span className="ml-0.5 text-[var(--color-danger)]">*</span>}
      </label>
      <div
        className="flex h-10 items-stretch overflow-hidden rounded-lg border focus-within:border-[var(--primary)]"
        style={{ borderColor: error ? 'var(--color-danger)' : 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}
      >
        {prefix && <span className="flex items-center whitespace-nowrap px-3 text-xs" style={side}>{prefix}</span>}
        <input
          type="number"
          value={value === undefined || value === null ? '' : String(value)}
          onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))}
          placeholder={def.placeholder}
          required={def.required}
          disabled={def.disabled || Boolean(def.compute)}
          autoComplete="off"
          min={def.min}
          max={def.max}
          step={def.step ?? 'any'}
          className="w-full min-w-0 bg-transparent px-3 text-sm outline-none disabled:opacity-60"
          style={{ color: 'var(--text-primary)' }}
        />
        {unit && <span className="flex items-center whitespace-nowrap px-3 text-xs" style={side}>{unit}</span>}
      </div>
      {def.helpText && <span className="form-hint mt-0">{def.helpText}</span>}
      {error && <span className="form-error mt-0">{error}</span>}
    </div>
  );
}

export function InlineForm({
  fields,
  initialValues,
  onSubmit,
  onSaved,
  onDirty,
  onReset,
  head,
  steps,
  body,
  side,
  footNote,
  submitLabel,
  onRemove,
  variant = 'tabs',
  below,
}: {
  /**
   * `tabs` (default): steps as a tab row, Reset/Remove/Save in the footer.
   * `guided`: steps as cards with a status line, and Back / Next in the footer.
   */
  variant?: 'tabs' | 'guided';
  /** Shown under the form card, in the same column (e.g. a danger zone). */
  below?: ReactNode;
  fields: FieldDef[];
  initialValues: Values;
  onSubmit: (values: Record<string, string | number | boolean>) => Promise<void>;
  onSaved?: (values: Values) => void;
  onDirty?: (dirty: boolean) => void;
  /** Extra state outside the field list (e.g. a rotation's week order) to put back on Reset. */
  onReset?: () => void;
  head: (c: FormCtx) => ReactNode;
  steps?: EditorStep[];
  body?: (c: FormCtx) => ReactNode;
  side?: (values: Values) => ReactNode;
  footNote?: ReactNode;
  submitLabel: string;
  onRemove?: () => void;
}) {
  const [seeded, setSeeded] = useState<Values>(() => seedValues(fields, initialValues));
  const [values, setValues] = useState<Values>(seeded);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [step, setStep] = useState(steps?.[0]?.k ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [dirty, setDirtyFlag] = useState(false);
  const invalidHandled = useRef(false);

  const defs = Object.fromEntries(fields.map((f) => [f.name, f]));
  const stepOf = (name: string | null | undefined) => (name ? steps?.find((s) => s.fields.includes(name))?.k : undefined);
  const markDirty = (d: boolean) => {
    setDirtyFlag(d);
    onDirty?.(d);
  };

  const set = (name: string, v: FieldValue) => {
    const next = applyComputed(fields, { ...values, [name]: v });
    setValues(next);
    setErrors((prev) => ({ ...prev, [name]: '' }));
    setMsg(null);
    markDirty(fields.some((f) => normalize(next[f.name]) !== normalize(seeded[f.name])));
  };

  const visible = (d: FieldDef) => !d.hidden && (!d.showIf || d.showIf(narrow(values)));

  const field = (name: string, o: FieldOpts = {}) => {
    const d = defs[name];
    if (!d || !visible(d)) return null;
    const def: FieldDef = { ...d, label: o.label ?? d.label, helpText: o.help ?? d.helpText, placeholder: o.placeholder ?? d.placeholder };
    const shown = d.requiredIf ? { ...def, required: def.required || d.requiredIf(narrow(values)) } : def;
    return (
      <div key={name} data-field={name} className={`min-w-0 ${o.full ? 'sm:col-span-2' : ''}`}>
        {d.type === 'number' && (o.unit || o.prefix) ? (
          <UnitNumber def={shown} value={values[name]} error={errors[name]} onChange={(v) => set(name, v)} unit={o.unit} prefix={o.prefix} />
        ) : (
          <Field def={shown} value={values[name]} error={errors[name]} onChange={(v) => set(name, v)} />
        )}
      </div>
    );
  };

  const choice = (name: string, hints: Record<string, string> = {}, labels: Record<string, string> = {}) => {
    const d = defs[name];
    if (!d || !visible(d) || !d.options) return null;
    const opts = d.options;
    return (
      <div key={name} data-field={name} className="min-w-0">
        <ChoiceCards
          name={name}
          value={String(values[name] ?? '')}
          onChange={(v) => set(name, opts.find((o) => String(o.value) === v)?.value ?? v)}
          options={opts.map((o) => ({ value: String(o.value), label: labels[String(o.value)] ?? o.label, hint: hints[String(o.value)] }))}
        />
        {errors[name] && <span className="form-error mt-1 block">{errors[name]}</span>}
      </div>
    );
  };

  const ctx: FormCtx = { values, set, field, choice, def: (n) => defs[n], errors, dirty };

  const reset = () => {
    setValues(seeded);
    setErrors({});
    setMsg(null);
    onReset?.();
    markDirty(false);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    // Same required check as FormModal (server-side Zod still has the last word).
    const newErrors: Record<string, string> = {};
    for (const f of fields) {
      if (f.showIf && !f.showIf(narrow(values))) continue;
      const isRequired = f.required || Boolean(f.requiredIf?.(narrow(values)));
      const v = values[f.name];
      if (isRequired && (v === undefined || v === '' || v === null)) newErrors[f.name] = `${f.label} is required`;
    }
    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      const first = fields.find((f) => newErrors[f.name])?.name;
      const s = stepOf(first);
      if (s) setStep(s);
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit(values as Record<string, string | number | boolean>);
      setSeeded(values);
      markDirty(false);
      setMsg({ ok: true, text: 'Saved.' });
      onSaved?.(values);
    } catch (err) {
      if (err instanceof FormSubmitError) {
        const onForm = fields.filter((f) => err.fieldErrors[f.name]);
        const notOnForm = Object.keys(err.fieldErrors).filter((k) => !fields.some((f) => f.name === k));
        setErrors((prev) => ({ ...prev, ...Object.fromEntries(onForm.map((f) => [f.name, `${f.label} ${err.fieldErrors[f.name]}`])) }));
        const parts = [...onForm.map((f) => `${f.label} ${err.fieldErrors[f.name]}`), ...notOnForm.map((k) => `${k} ${err.fieldErrors[k]}`)];
        setMsg({ ok: false, text: `Please correct: ${parts.join('; ')}` });
        const s = stepOf(onForm[0]?.name);
        if (s) setStep(s);
      } else {
        setMsg({ ok: false, text: err instanceof Error ? err.message : 'Submission failed' });
      }
    } finally {
      setSubmitting(false);
    }
  };

  /** A browser min/max check failed on a field in a hidden step: open that step and show the message there. */
  const onInvalid = (e: FormEvent) => {
    if (invalidHandled.current) return;
    invalidHandled.current = true;
    setTimeout(() => { invalidHandled.current = false; }, 0);
    const el = e.target as HTMLInputElement;
    const s = stepOf(el.closest('[data-field]')?.getAttribute('data-field'));
    if (s && s !== step) {
      setStep(s);
      requestAnimationFrame(() => el.reportValidity?.());
    }
  };

  const guided = variant === 'guided';
  const stepIdx = steps ? steps.findIndex((s) => s.k === step) : -1;
  const prevStep = steps && stepIdx > 0 ? steps[stepIdx - 1] : undefined;
  const nextStep = steps && stepIdx >= 0 && stepIdx < steps.length - 1 ? steps[stepIdx + 1] : undefined;

  const editor = (
    <form onSubmit={submit} onInvalidCapture={onInvalid} className="min-w-0 overflow-hidden rounded-2xl border" style={card}>
      <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3" style={{ borderColor: 'var(--border-main)' }}>
        {head(ctx)}
      </div>

      {guided && steps && steps.length > 0 && (
        <div
          className="grid grid-cols-1 gap-2 border-b px-4 py-3 sm:grid-cols-3"
          style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}
          role="tablist"
          aria-label="Setup steps"
        >
          {steps.map((s) => {
            const on = s.k === step;
            const bad = s.fields.some((n) => errors[n]);
            const done = !bad && Boolean(s.done?.(values));
            const circle = bad
              ? { backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger)' }
              : on
                ? { backgroundColor: 'var(--primary)', color: 'var(--primary-foreground, #fff)' }
                : done
                  ? { backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success-text)' }
                  : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' };
            const line = bad ? 'Needs a fix' : [s.note, on && done ? 'Valid ✓' : ''].filter(Boolean).join(' · ');
            return (
              <button
                key={s.k}
                role="tab"
                aria-selected={on}
                type="button"
                onClick={() => setStep(s.k)}
                className="flex min-w-0 items-center gap-2.5 rounded-xl border p-2.5 text-left transition-shadow hover:shadow-sm"
                style={{
                  backgroundColor: 'var(--bg-card)',
                  borderColor: bad ? 'var(--color-danger)' : on ? 'var(--primary)' : 'var(--border-main)',
                  boxShadow: on ? '0 0 0 1px var(--primary)' : undefined,
                }}
              >
                <span className="grid h-6 w-6 flex-none place-items-center rounded-full text-[11px] font-semibold" style={circle}>
                  {bad ? '!' : done && !on ? <Check className="h-3.5 w-3.5" aria-hidden /> : s.k}
                </span>
                <span className="min-w-0">
                  <span className={`block truncate text-sm ${on ? 'font-semibold' : 'font-medium'}`} style={{ color: 'var(--text-primary)' }}>{s.label}</span>
                  {line && (
                    <span className="block truncate text-[11px] font-medium" style={{ color: bad ? 'var(--color-danger)' : on ? 'var(--primary)' : 'var(--text-muted)' }}>
                      {line}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {!guided && steps && steps.length > 0 && (
        <div className="flex gap-1 overflow-x-auto border-b px-2" style={{ borderColor: 'var(--border-main)' }} role="tablist">
          {steps.map((s) => {
            const on = s.k === step;
            const bad = s.fields.some((n) => errors[n]);
            return (
              <button
                key={s.k}
                role="tab"
                aria-selected={on}
                type="button"
                onClick={() => setStep(s.k)}
                className="whitespace-nowrap border-b-2 px-3 py-2.5 text-sm"
                style={{ borderColor: on ? 'var(--primary)' : 'transparent', color: bad ? 'var(--color-danger)' : on ? 'var(--primary)' : 'var(--text-muted)', fontWeight: on ? 600 : 400 }}
              >
                <span className="mr-1.5 inline-grid h-5 w-5 place-items-center rounded-full text-[10px]" style={on ? { backgroundColor: 'var(--primary)', color: '#fff' } : { backgroundColor: 'var(--bg-subtle)' }}>{s.k}</span>
                {s.label}
              </button>
            );
          })}
        </div>
      )}

      <div className="p-4 sm:p-5">
        {steps?.map((s) => (
          <div key={s.k} hidden={s.k !== step} role="tabpanel">
            {s.render(ctx)}
          </div>
        ))}
        {body?.(ctx)}
        {msg && (
          <div
            className="mt-4 rounded-xl px-3 py-2 text-sm"
            role={msg.ok ? 'status' : 'alert'}
            style={msg.ok ? { backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success-text)' } : { backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger-text)' }}
          >
            {msg.text}
          </div>
        )}
      </div>

      {guided ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => prevStep && setStep(prevStep.k)}
              disabled={!prevStep}
              className="inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-sm font-medium transition hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-45"
              style={quietBtn}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden />
              Back
            </button>
            {footNote && <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{footNote}</span>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {dirty && (
              <button type="button" onClick={reset} disabled={submitting} className="rounded-lg border px-3.5 py-2 text-sm font-medium transition hover:opacity-80 disabled:opacity-50" style={quietBtn}>
                Reset
              </button>
            )}
            {onRemove && (
              <button type="button" onClick={onRemove} disabled={submitting} className="rounded-lg border px-3.5 py-2 text-sm font-medium transition hover:opacity-80 disabled:opacity-50" style={{ ...quietBtn, color: 'var(--color-danger)' }}>
                Remove
              </button>
            )}
            {nextStep ? (
              <>
                <button type="submit" disabled={submitting} className="rounded-lg border px-4 py-2 text-sm font-medium transition hover:opacity-80 disabled:opacity-50" style={quietBtn}>
                  {submitting ? 'Saving…' : submitLabel}
                </button>
                <button
                  type="button"
                  onClick={() => setStep(nextStep.k)}
                  className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold transition hover:opacity-90"
                  style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-foreground, #fff)' }}
                >
                  Next: {nextStep.label}
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </button>
              </>
            ) : (
              <button type="submit" disabled={submitting} className="rounded-lg px-4 py-2 text-sm font-semibold transition hover:opacity-90 disabled:opacity-50" style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-foreground, #fff)' }}>
                {submitting ? 'Saving…' : submitLabel}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 border-t px-4 py-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
          <span className="min-w-[180px] flex-1 text-xs" style={{ color: 'var(--text-muted)' }}>{footNote}</span>
          <button type="button" onClick={reset} disabled={submitting} className="rounded-lg border px-3.5 py-2 text-sm font-medium transition hover:opacity-80 disabled:opacity-50" style={quietBtn}>
            Reset
          </button>
          {onRemove && (
            <button type="button" onClick={onRemove} disabled={submitting} className="rounded-lg border px-3.5 py-2 text-sm font-medium transition hover:opacity-80 disabled:opacity-50" style={{ ...quietBtn, color: 'var(--color-danger)' }}>
              Remove
            </button>
          )}
          <button type="submit" disabled={submitting} className="rounded-lg px-4 py-2 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-50" style={{ backgroundColor: 'var(--primary)' }}>
            {submitting ? 'Saving…' : submitLabel}
          </button>
        </div>
      )}
    </form>
  );

  return (
    <WithSide side={side?.(values)}>
      {editor}
      {below}
    </WithSide>
  );
}

const quietBtn = { borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' } as const;

/** The record's name as the editor title — still the page's own required `name` field. */
export function NameInput({ c, label }: { c: FormCtx; label: string }) {
  const d = c.def('name');
  return (
    <span data-field="name" className="min-w-0 flex-1">
      <input
        aria-label={label}
        value={c.values.name === undefined || c.values.name === null ? '' : String(c.values.name)}
        onChange={(e) => c.set('name', e.target.value)}
        placeholder={d?.placeholder ?? label}
        required={d?.required}
        maxLength={d?.maxLength}
        autoComplete="off"
        className="w-full min-w-0 bg-transparent text-base font-semibold outline-none"
        style={{ color: 'var(--text-primary)' }}
      />
    </span>
  );
}

/** "Unsaved changes" — shown in the title row while the form differs from what was saved. */
export function UnsavedDot({ c }: { c: FormCtx }) {
  if (!c.dirty) return null;
  return (
    <span className="inline-flex flex-none items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ backgroundColor: 'var(--color-warning-bg)', color: 'var(--color-warning-text)' }}>
      <i className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: 'var(--color-warning)' }} aria-hidden />
      Unsaved changes
    </span>
  );
}

/** The record's Active tick in the editor title row (the page's own `isActive` field). */
export function ActiveTick({ c }: { c: FormCtx }) {
  const on = Boolean(c.values.isActive);
  return (
    <label
      className="flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium"
      style={on ? { backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success-text)' } : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
    >
      <input type="checkbox" checked={on} onChange={(e) => c.set('isActive', e.target.checked)} style={{ accentColor: 'var(--color-success)' }} />
      Active
    </label>
  );
}

/** Errors on the title-row fields (name), shown under it. */
export function HeadError({ text }: { text?: string }) {
  if (!text) return null;
  return <span className="form-error mt-0 w-full">{text}</span>;
}
