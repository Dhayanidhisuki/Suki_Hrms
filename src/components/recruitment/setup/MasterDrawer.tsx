'use client';

/**
 * Add / edit drawer for any Recruitment Setup section, built from the
 * section's `fields` with the shared Field kit inside the shared Drawer.
 * Validation shows under each field; the server's reason shows above the
 * footer. Focus goes back to whatever opened it when it closes.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Drawer, Field, useConfirm, type FieldDef } from '@/components/ui';
import { FIELD_OPTION_SOURCES } from './config';
import type { OptionMap, Row, SectionConfig } from './types';

type Values = Record<string, string | number | boolean | undefined>;

export interface DrawerTarget {
  section: SectionConfig;
  /** null = add. */
  row: Row | null;
  /** Prefill for add (starters, header action). */
  initial?: Record<string, unknown>;
}

/** Mount with a `key` per target; the form starts from that target. */
interface Props {
  target: DrawerTarget;
  options: OptionMap;
  canEdit: boolean;
  onClose: () => void;
  onCreate: (s: SectionConfig, values: Record<string, unknown>) => Promise<unknown>;
  onSave: (s: SectionConfig, row: Row, values: Record<string, unknown>) => Promise<unknown>;
  onRemove: (s: SectionConfig, row: Row) => Promise<boolean>;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function initialValues(fields: FieldDef[], target: DrawerTarget): Values {
  const out: Values = {};
  for (const f of fields) {
    const raw = target.row ? target.row[f.name] : target.initial?.[f.name] ?? f.defaultValue;
    out[f.name] = raw === null || raw === undefined ? (f.type === 'checkbox' ? false : '') : (raw as string | number | boolean);
  }
  return out;
}

function validate(fields: FieldDef[], values: Values): Record<string, string> {
  const errs: Record<string, string> = {};
  for (const f of fields) {
    const v = values[f.name];
    const empty = v === '' || v === undefined || v === null;
    if (f.required && empty) errs[f.name] = `Enter ${f.label.toLowerCase()}`;
    else if (f.type === 'number' && !empty) {
      const n = Number(v);
      if (Number.isNaN(n)) errs[f.name] = 'Enter a number';
      else if (typeof f.min === 'number' && n < f.min) errs[f.name] = `Use ${f.min} or more`;
      else if (typeof f.max === 'number' && n > f.max) errs[f.name] = `Use ${f.max} or less`;
    } else if (f.maxLength && typeof v === 'string' && v.length > f.maxLength) errs[f.name] = `Keep it to ${f.maxLength} characters`;
  }
  return errs;
}

export default function MasterDrawer({ target, options, canEdit, onClose, onCreate, onSave, onRemove }: Props) {
  const { confirm } = useConfirm();
  const [values, setValues] = useState<Values>(() => initialValues(target.section.fields ?? [], target));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Whatever had focus when the drawer opened gets it back on close.
  const [trigger] = useState<HTMLElement | null>(() => (typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null)));
  const bodyRef = useRef<HTMLFormElement>(null);

  const fields = useMemo<FieldDef[]>(() => {
    const base = target.section.fields ?? [];
    return base.map((f) => {
      const src = FIELD_OPTION_SOURCES[f.name];
      const withOpts = src && options[src] ? { ...f, options: options[src] } : f;
      return canEdit ? withOpts : { ...withOpts, disabled: true };
    });
  }, [target, options, canEdit]);

  // Move focus into the panel.
  useEffect(() => {
    const t = window.setTimeout(() => bodyRef.current?.querySelector<HTMLElement>('input, textarea, button[role="combobox"], button')?.focus(), 30);
    return () => window.clearTimeout(t);
  }, []);

  const close = () => {
    onClose();
    const el = trigger;
    window.setTimeout(() => { if (el?.isConnected) el.focus(); }, 0);
  };

  const { section, row } = target;
  const adding = !row;
  const name = row ? String(row[section.nameField] ?? '') : '';

  const submit = async () => {
    const errs = { ...validate(fields, values), ...(section.validate?.(values) ?? {}) };
    setErrors(errs);
    setFormError(null);
    if (Object.keys(errs).length) {
      bodyRef.current?.querySelector<HTMLElement>('[data-invalid="true"] input, [data-invalid="true"] textarea, [data-invalid="true"] button')?.focus();
      return;
    }
    const payload: Record<string, unknown> = {};
    for (const f of fields) {
      const v = values[f.name];
      payload[f.name] = v === '' ? null : f.type === 'number' && v !== undefined ? Number(v) : v;
    }
    setBusy(true);
    try {
      if (adding) await onCreate(section, { ...(target.initial ?? {}), ...payload });
      else await onSave(section, row, payload);
      close();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!row) return;
    const ok = await confirm({
      title: `Remove ${section.noun}?`,
      message: `“${name}” will no longer be offered. Records that already use it keep it.`,
      confirmLabel: `Remove ${section.noun}`,
      tone: 'danger',
    });
    if (!ok) return;
    if (await onRemove(section, row)) close();
  };

  return (
    <Drawer
      open
      width="md"
      title={adding ? `Add ${section.noun}` : `Edit ${section.noun}`}
      subtitle={adding ? section.description : [row?.[section.codeField ?? ''] as string | undefined, name].filter(Boolean).join(' · ')}
      onClose={close}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            {!adding && section.allowDelete && canEdit && (
              <Button variant="ghost" size="sm" onClick={remove} style={{ color: 'var(--color-danger)' }}>
                Remove {section.noun}
              </Button>
            )}
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={close}>Cancel</Button>
            {canEdit && (
              <Button variant="primary" loading={busy} onClick={submit}>
                {adding ? `Add ${section.noun}` : 'Save changes'}
              </Button>
            )}
          </div>
        </div>
      }
    >
      <form
        ref={bodyRef}
        className="grid grid-cols-1 gap-4 sm:grid-cols-2"
        onSubmit={(e) => { e.preventDefault(); void submit(); }}
        noValidate
      >
        {fields.map((f) => (
          <div key={f.name} data-invalid={errors[f.name] ? 'true' : undefined} className={(f.span ?? (f.type === 'textarea' ? 'full' : 'half')) === 'full' ? 'sm:col-span-2' : ''}>
            <Field
              def={f}
              value={values[f.name]}
              error={errors[f.name]}
              onChange={(v) => {
                setValues((p) => ({ ...p, [f.name]: v }));
                if (errors[f.name]) setErrors((p) => { const n = { ...p }; delete n[f.name]; return n; });
              }}
            />
          </div>
        ))}
        {formError && (
          <p role="alert" className="sm:col-span-2 rounded-lg px-3 py-2 text-sm" style={{ background: 'var(--color-danger-bg)', color: 'var(--color-danger)' }}>
            {cap(formError)}
          </p>
        )}
        <button type="submit" hidden aria-hidden tabIndex={-1} />
      </form>
    </Drawer>
  );
}
