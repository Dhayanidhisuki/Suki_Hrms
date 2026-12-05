/**
 * Reusable single-row config page for company-scoped settings (Phase 2A).
 * Unlike SlabPage (list CRUD), this is a single form that loads one config
 * row (or defaults) and saves via PUT. Used by LomConfig, RoundingConfig,
 * PayrollValidationConfig, PayrollWorkflowConfig, PayrollDisplayConfig.
 */

'use client';

import { useState, useEffect, useCallback, type ReactNode } from 'react';
import { Field, useToast, type FieldDef } from '@/components/ui';
import { CircleCheck } from 'lucide-react';
import { WithSide } from '@/components/masters-ui/SideCards';
import { ChoiceCards } from '@/components/leave-policy/controls';

/** A named group of fields, rendered as its own card with a heading. */
export interface ConfigSection {
  title: string;
  description?: string;
  icon?: ReactNode;
  fields: FieldDef[];
}

interface SingleConfigPageProps {
  title: string;
  description: string;
  apiPath: string;
  /** Flat field list — the original shape, still supported for the 5 pages
   * that don't need grouping. */
  fields?: FieldDef[];
  /** Grouped alternative to `fields`, for a policy page with distinct rule
   * clusters (grace rules vs. thresholds vs. toggles). Takes precedence over
   * `fields` when both are given. */
  sections?: ConfigSection[];
  icon?: ReactNode;
  /** Short affirmative chip next to the title, e.g. "Policy Active & Enforced". */
  statusLabel?: string;
  /** Values to show for fields the API doesn't return. Pass a constant (defined outside the component). */
  defaults?: Record<string, string | number | boolean | null>;
  /** Shown under the fields with the form's current (unsaved) values, e.g. a worked example. */
  renderBelow?: (values: Record<string, string | number | boolean | null>) => ReactNode;
  /**
   * Opt-in (Masters redesign 2026-11-28). Omit all three = page unchanged.
   * side: right-hand column (plain words, try it) from the current values.
   * cards: select fields drawn as choice cards — name → a line under each
   *   option (by option value); same value saved as the dropdown.
   * stacked: sections one under another instead of two-up.
   */
  side?: (values: Record<string, string | number | boolean | null>) => ReactNode;
  cards?: Record<string, Record<string, string>>;
  stacked?: boolean;
  /**
   * Last updated / Reset / Save inside the form card, under a line, instead of
   * a row under both columns — keeps them in line with the form when there is
   * a side panel (Bonus page, 2026-12-04). Only without `sections`.
   */
  footerInCard?: boolean;
}

export default function SingleConfigPage({
  title,
  description,
  apiPath,
  fields,
  sections,
  icon,
  statusLabel,
  defaults,
  renderBelow,
  side,
  cards,
  stacked,
  footerInCard = false,
}: SingleConfigPageProps) {
  const [values, setValues] = useState<Record<string, string | number | boolean | null>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(apiPath);
      if (!res.ok) throw new Error('Failed to fetch');
      const json = await res.json();
      // API returns null when no config row exists yet — render defaults.
      setValues({ ...defaults, ...json });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [apiPath, toast, defaults]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch(apiPath, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => null);
        throw new Error(json?.error ?? 'Failed to save');
      }
      const json = await res.json();
      setValues({ ...defaults, ...json });
      toast.success('Saved successfully.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setSaving(false);
    }
  };

  const updateField = (name: string, value: string | number | boolean) => {
    setValues((prev) => ({ ...prev, [name]: value }));
  };

  /** A select listed in `cards` is drawn as choice cards, otherwise the usual field. */
  const renderField = (field: FieldDef) => {
    const hints = cards?.[field.name];
    if (hints && field.type === 'select' && field.options) {
      return (
        <div key={field.name} className="sm:col-span-2 md:col-span-2">
          <div className="mb-1.5 text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
            {field.label}{field.required ? ' *' : ''}
          </div>
          <ChoiceCards
            name={field.name}
            value={String(values[field.name] ?? '')}
            onChange={(v) => updateField(field.name, v)}
            options={field.options.map((o) => ({ value: String(o.value), label: o.label, hint: hints[String(o.value)] }))}
          />
          {field.helpText && <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>{field.helpText}</p>}
        </div>
      );
    }
    return (
      <Field
        key={field.name}
        def={field}
        value={values[field.name] ?? undefined}
        onChange={(v) => updateField(field.name, v)}
      />
    );
  };

  const shown = (list: FieldDef[]) =>
    list.filter((f) => !f.showIf || f.showIf(values as Record<string, string | number | boolean | undefined>));

  if (loading) {
    return (
      <div className="flex items-center justify-center p-12">
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Loading…</p>
      </div>
    );
  }

  const inCard = footerInCard && !sections;
  const footer = (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          {typeof values.updatedAt === 'string' && values.updatedAt
            ? `Last updated: ${new Date(values.updatedAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}`
            : ''}
        </p>
        <div className="flex gap-3">
          <button
            onClick={fetchData}
            disabled={saving}
            className="rounded-lg border px-4 py-2 text-sm font-medium transition hover:opacity-80 disabled:opacity-50"
            style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
          >
            Reset
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="rounded-lg px-4 py-2 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
            style={{ backgroundColor: 'var(--primary)' }}
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2.5">
        {icon && (
          <span className="[&_svg]:h-6 [&_svg]:w-6" style={{ color: 'var(--primary)' }}>
            {icon}
          </span>
        )}
        <h1 className="text-xl font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</h1>
        {statusLabel && (
          <span
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium"
            style={{ backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success)' }}
          >
            <CircleCheck className="h-3.5 w-3.5" />
            {statusLabel}
          </span>
        )}
      </div>
      <p className="-mt-3 text-sm" style={{ color: 'var(--text-muted)' }}>{description}</p>

      <WithSide side={side?.(values)}>
      {sections ? (
        <div className={stacked ? 'grid grid-cols-1 gap-4' : 'grid grid-cols-1 gap-4 lg:grid-cols-2'}>
          {sections.map((section) => (
            <div
              key={section.title}
              className="rounded-xl border p-6"
              style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}
            >
              <div className="mb-4 flex items-start gap-3">
                {section.icon && (
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg [&_svg]:h-4.5 [&_svg]:w-4.5"
                    style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}
                  >
                    {section.icon}
                  </span>
                )}
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{section.title}</h2>
                  {section.description && (
                    <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>{section.description}</p>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {shown(section.fields).map(renderField)}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border p-6" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {shown(fields ?? []).map(renderField)}
          </div>
          {inCard && <div className="mt-6 border-t pt-4" style={{ borderColor: 'var(--border-main)' }}>{footer}</div>}
        </div>
      )}

      {renderBelow?.(values)}
      </WithSide>

      {!inCard && footer}
    </div>
  );
}
