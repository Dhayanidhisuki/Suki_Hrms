'use client';

import Checkbox from './Checkbox';
import SearchableSelect from './SearchableSelect';
import DateInput from './DateInput';
import MultiSelect from './MultiSelect';
import InfoTip from './InfoTip';

export type FieldType = 'text' | 'number' | 'email' | 'password' | 'date' | 'time' | 'select' | 'multiselect' | 'checkbox' | 'textarea' | 'file' | 'repeater' | 'color' | 'stepper' | 'toggles';

export interface FieldOption {
  label: string;
  value: string | number;
  /** Multiselect only, opt-in: heading drawn where the group changes. */
  group?: string;
  /** Multiselect only, opt-in: muted second line under the label. */
  hint?: string;
}

/**
 * Convention for the order of a master's field list, so a new page reads the
 * same as every other one: Code, Name, then FK/lookup selects, then the
 * rest of the record's own details, then Active last. Not enforced in code —
 * SimpleMasterPage/SlabPage prepend Code/Name and append Active for you, so
 * only `extraFields`/`fields` need to follow this for the middle section.
 */
export interface FieldDef {
  name: string;
  label: string;
  type: FieldType;
  required?: boolean;
  /**
   * Width in the form's 2-column grid. Explicit 'half'/'full' always wins.
   * Omitted, it's inferred from `type`: 'textarea' and 'repeater' default to
   * 'full' (they need the room), everything else defaults to 'half' (codes,
   * selects, dates, numbers, checkboxes read fine two-up). Collapses to one
   * column on small screens regardless.
   */
  span?: 'half' | 'full';
  placeholder?: string;
  options?: FieldOption[];
  min?: number | string; // string for date-type fields, e.g. '2026-08-30'
  max?: number | string;
  maxLength?: number;
  step?: string;
  defaultValue?: string | number | boolean;
  helpText?: string;
  /** Guideline behind an ⓘ next to the label: what the field is, when to fill it, an example, "leave empty if …". */
  info?: string;
  /**
   * Group heading. FormModal draws a full-width heading before the first visible
   * field of each new section (fields keep their order). Forms without sections are unchanged.
   */
  section?: string;
  disabled?: boolean;
  /** When set, FormModal derives this field's value from the rest of the
   * form on every change (e.g. an auto-generated code) and renders it
   * read-only regardless of `disabled`. Narrow type (not FieldValue) so
   * existing compute functions keep type-checking unchanged — a repeater
   * field's own row array isn't meant to feed a `compute`. */
  compute?: (values: Record<string, string | number | boolean | undefined>) => string | number;
  /** When set, FormModal hides this field unless it returns true for the
   * form's current values (e.g. a percentage that only applies to one tier). */
  showIf?: (values: Record<string, string | number | boolean | undefined>) => boolean;
  /** When set, FormModal treats this field as required (validation + asterisk)
   * whenever it returns true for the form's current values, in addition to
   * the static `required` flag. */
  requiredIf?: (values: Record<string, string | number | boolean | undefined>) => boolean;
  /** When true, FormModal never renders this field at all (still computes
   * and submits its value via `compute`) — for fields fully derived from
   * the rest of the form with nothing for the user to see or edit. */
  hidden?: boolean;
  /** Required when type is 'repeater': the columns of each sub-row, rendered with the same Field component. Value is an array of {columnName: value} records. A `hidden` column isn't rendered but its `defaultValue` is still seeded into every new row — for NOT NULL child-table columns the user never chooses. */
  repeaterConfig?: { columns: FieldDef[]; addLabel?: string };
  /** For type 'stepper': trailing label after the +/- input, e.g. 'days / year'. */
  unit?: string;
  /** For type 'select': opt-in only — renders the trigger as a typable text
   * input (type straight in to filter) instead of the default click-to-open
   * button. Every other select keeps the existing click-first behavior. */
  typeToSearch?: boolean;
}

/** One row of a repeater field — column name to that column's value. */
export type RepeaterRow = Record<string, string | number | boolean>;

/** Everything a form field's value can be, including a repeater's row array
 * and a multiselect's array of selected option values (as strings). */
export type FieldValue = string | number | boolean | RepeaterRow[] | string[];

interface FieldProps {
  def: FieldDef;
  value: FieldValue | undefined;
  error?: string;
  /** Narrow type (not FieldValue) so every existing caller's handler keeps
   * type-checking unchanged. The repeater branch below casts its own array
   * through this — contained here, invisible to callers who don't use one. */
  onChange: (value: string | number | boolean) => void;
}

function RepeaterField({
  columns,
  rows,
  onChange,
  addLabel,
}: {
  columns: FieldDef[];
  rows: RepeaterRow[];
  onChange: (rows: RepeaterRow[]) => void;
  addLabel?: string;
}) {
  const addRow = () => {
    const blank: RepeaterRow = {};
    for (const c of columns) if (c.defaultValue !== undefined) blank[c.name] = c.defaultValue;
    onChange([...rows, blank]);
  };
  const updateRow = (idx: number, name: string, val: string | number | boolean) => {
    onChange(rows.map((r, i) => (i === idx ? { ...r, [name]: val } : r)));
  };
  const removeRow = (idx: number) => onChange(rows.filter((_, i) => i !== idx));
  const visible = columns.filter((c) => !c.hidden);

  return (
    <div className="flex flex-col gap-2">
      {rows.length === 0 && (
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          No rows added yet.
        </p>
      )}
      {rows.map((row, idx) => (
        <div
          key={idx}
          className="flex items-end gap-2 rounded-lg border p-2"
          style={{ borderColor: 'var(--border-main)' }}
        >
          <div className="grid flex-1 gap-2" style={{ gridTemplateColumns: `repeat(${visible.length}, minmax(0, 1fr))` }}>
            {visible.map((col) => (
              <Field key={col.name} def={col} value={row[col.name]} onChange={(v) => updateRow(idx, col.name, v as string | number | boolean)} />
            ))}
          </div>
          <button
            type="button"
            onClick={() => removeRow(idx)}
            className="mb-1.5 shrink-0 text-xs font-medium hover:underline"
            style={{ color: 'var(--color-danger)' }}
          >
            Remove
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={addRow}
        className="self-start rounded-lg border px-3 py-1.5 text-xs font-medium"
        style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
      >
        + {addLabel ?? 'Add row'}
      </button>
    </div>
  );
}

export default function Field({ def, value, error, onChange }: FieldProps) {
  // .form-control is the design-system input (globals.css); the error ring is
  // the only thing we still set per-field.
  const inputClass = `form-control ${error ? 'border-[var(--color-danger)] focus:border-[var(--color-danger)]' : ''}`;
  const baseStyle = error
    ? { boxShadow: '0 0 0 3px color-mix(in srgb, var(--color-danger) 22%, transparent)' }
    : undefined;

  return (
    <div className="flex flex-col gap-1">
      <label className="form-label mb-0">
        {def.label}
        {def.required && <span className="ml-0.5 text-[var(--color-danger)]">*</span>}
        {def.info && <InfoTip text={def.info} label={`About ${def.label}`} />}
      </label>

      {def.type === 'checkbox' ? (
        <label className="flex items-center gap-2 cursor-pointer">
          <Checkbox
            checked={Boolean(value)}
            onChange={(c) => onChange(c)}
          />
          <span className="text-sm" style={{ color: 'var(--text-muted)' }}>
            {def.helpText ?? 'Yes'}
          </span>
        </label>
      ) : def.type === 'textarea' ? (
        <textarea
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value)}
          placeholder={def.placeholder}
          required={def.required}
          disabled={def.disabled}
          autoComplete="off"
          className={inputClass}
          style={baseStyle}
          rows={3}
        />
      ) : def.type === 'select' ? (
        <SearchableSelect
          value={value as string | number | undefined}
          options={def.options ?? []}
          onChange={(v) => onChange(v === '' ? '' : v)}
          disabled={def.disabled}
          error={Boolean(error)}
          typeToSearch={def.typeToSearch}
        />
      ) : def.type === 'multiselect' ? (
        <MultiSelect
          values={(value as string[] | undefined) ?? []}
          options={(def.options ?? []).map((o) => ({ value: String(o.value), label: o.label, group: o.group, hint: o.hint }))}
          onChange={(v) => (onChange as unknown as (v: string[]) => void)(v)}
          disabled={def.disabled}
          placeholder={def.placeholder}
        />
      ) : def.type === 'toggles' ? (
        // Few options as on/off buttons, any number on at once (value: string[]).
        <div className="flex flex-wrap gap-2" role="group" aria-label={def.label}>
          {(def.options ?? []).map((o) => {
            const picked = ((value as string[] | undefined) ?? []).map(String);
            const on = picked.includes(String(o.value));
            return (
              <button
                key={String(o.value)}
                type="button"
                aria-pressed={on}
                disabled={def.disabled}
                onClick={() =>
                  (onChange as unknown as (v: string[]) => void)(
                    on ? picked.filter((p) => p !== String(o.value)) : [...picked, String(o.value)],
                  )
                }
                className="inline-flex min-w-[92px] items-center justify-center gap-1.5 rounded-lg border px-4 py-2 text-sm font-semibold transition disabled:opacity-50"
                style={
                  on
                    ? { borderColor: 'var(--primary)', backgroundColor: 'var(--primary)', color: '#fff' }
                    : { borderColor: error ? 'var(--color-danger)' : 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }
                }
              >
                {on && <span aria-hidden>✓</span>}
                {o.label}
              </button>
            );
          })}
        </div>
      ) : def.type === 'repeater' ? (
        <RepeaterField
          columns={def.repeaterConfig?.columns ?? []}
          rows={(value as RepeaterRow[] | undefined) ?? []}
          onChange={(rows) => (onChange as unknown as (v: RepeaterRow[]) => void)(rows)}
          addLabel={def.repeaterConfig?.addLabel}
        />
      ) : def.type === 'color' ? (
        <div className="flex items-center gap-2">
          <input
            type="color"
            value={typeof value === 'string' && value ? value : '#3b82f6'}
            onChange={(e) => onChange(e.target.value)}
            disabled={def.disabled}
            className="h-10 w-12 shrink-0 cursor-pointer rounded-lg border p-1"
            style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}
          />
          <input
            type="text"
            value={value === undefined || value === null ? '' : String(value)}
            onChange={(e) => onChange(e.target.value)}
            placeholder={def.placeholder ?? '#3b82f6'}
            disabled={def.disabled}
            autoComplete="off"
            className={inputClass}
            style={baseStyle}
          />
        </div>
      ) : def.type === 'stepper' ? (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onChange(Math.max(typeof def.min === 'number' ? def.min : 0, Number(value ?? 0) - 1))}
            disabled={def.disabled}
            className="h-9 w-9 rounded-lg border text-lg font-medium leading-none disabled:opacity-50"
            style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
            aria-label="Decrease"
          >
            −
          </button>
          <input
            type="number"
            value={value === undefined || value === null ? '' : String(value)}
            onChange={(e) => {
              const min = typeof def.min === 'number' ? def.min : 0;
              const max = typeof def.max === 'number' ? def.max : Infinity;
              onChange(e.target.value === '' ? 0 : Math.min(max, Math.max(min, Number(e.target.value))));
            }}
            min={def.min}
            max={def.max}
            step={def.step ?? '0.5'}
            disabled={def.disabled}
            className="w-20 rounded-lg border px-3 py-2 text-sm text-center"
            style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}
          />
          <button
            type="button"
            onClick={() => onChange(Math.min(typeof def.max === 'number' ? def.max : Infinity, Number(value ?? 0) + 1))}
            disabled={def.disabled}
            className="h-9 w-9 rounded-lg border text-lg font-medium leading-none disabled:opacity-50"
            style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
            aria-label="Increase"
          >
            +
          </button>
          {def.unit && <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{def.unit}</span>}
        </div>
      ) : def.type === 'date' ? (
        <DateInput
          value={value === undefined || value === null ? '' : String(value)}
          onChange={(e) => onChange(e.target.value)}
          placeholder={def.placeholder}
          required={def.required}
          disabled={def.disabled || Boolean(def.compute)}
          min={typeof def.min === 'string' ? def.min : undefined}
          max={typeof def.max === 'string' ? def.max : undefined}
          className={inputClass}
          style={baseStyle}
        />
      ) : (
        <input
          type={def.type}
          value={value === undefined || value === null ? '' : String(value)}
          onChange={(e) =>
            onChange(
              def.type === 'number'
                ? e.target.value === ''
                  ? ''
                  : Number(e.target.value)
                : e.target.value
            )
          }
          placeholder={def.placeholder}
          required={def.required}
          disabled={def.disabled || Boolean(def.compute)}
          // Chrome ignores autocomplete="off" on password fields (and the
          // field next to it) and offers a saved credential anyway — this is
          // what filled in the logged-in admin's own email/password on a
          // brand-new "Add User" form. "new-password" is the token Chrome
          // actually honors: it means "this creates a new credential, don't
          // suggest an existing one," which also stops it pairing a saved
          // username into the adjacent field.
          autoComplete={def.type === 'password' ? 'new-password' : 'off'}
          min={def.min}
          max={def.max}
          maxLength={def.maxLength}
          // Number inputs take whole or decimal values unless a field asks for a specific step — the server decides what is valid.
          step={def.step ?? (def.type === 'number' ? 'any' : undefined)}
          className={inputClass}
          style={baseStyle}
        />
      )}

      {def.helpText && def.type !== 'checkbox' && (
        <span className="form-hint mt-0">
          {def.helpText}
        </span>
      )}
      {error && <span className="form-error mt-0">{error}</span>}
    </div>
  );
}
