'use client';

import { useState, useEffect, useCallback } from 'react';
import Field, { FieldDef, FieldValue } from './Field';

interface FormModalProps {
  title: string;
  fields: FieldDef[];
  initialValues?: Record<string, FieldValue | undefined>;
  isOpen: boolean;
  onClose: () => void;
  /**
   * Kept at the original narrow type so every existing handler across the
   * app still type-checks unchanged. A page whose fields include a
   * 'repeater' gets the real RepeaterRow[] values at runtime regardless —
   * this annotation is just conservative for everyone who doesn't use one.
   * Write `onSubmit: (values: Record<string, FieldValue>) => ...` locally
   * (import FieldValue from '@/components/ui') to get that field typed.
   */
  onSubmit: (values: Record<string, string | number | boolean>) => Promise<void>;
  submitLabel?: string;
  children?: React.ReactNode;
  /** 'md' (default, current centered ~512px modal) · 'lg' (centered, wider — for forms with many fields, e.g. Full & Final Config) · 'drawer' (full-height panel sliding in from the right, for the largest forms). */
  size?: 'md' | 'lg' | 'drawer';
}

const SIZE_CLASS: Record<'md' | 'lg' | 'drawer', string> = {
  md: 'max-h-[90vh] w-full max-w-lg rounded-2xl',
  lg: 'max-h-[90vh] w-full max-w-2xl rounded-2xl',
  drawer: 'h-full w-full max-w-xl',
};

/** compute/showIf/requiredIf stay narrow-typed (see FieldDef) since no field's
 * predicate is meant to branch on a repeater's row array — this narrows the
 * form's internal wide `values` back down for those calls. */
const narrow = (v: Record<string, FieldValue | undefined>) => v as Record<string, string | number | boolean | undefined>;

export default function FormModal({
  title,
  fields,
  initialValues,
  isOpen,
  onClose,
  onSubmit,
  submitLabel = 'Save',
  children,
  size = 'md',
}: FormModalProps) {
  const [values, setValues] = useState<Record<string, FieldValue | undefined>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const applyComputedFields = useCallback(
    (v: Record<string, FieldValue | undefined>) => {
      let next = v;
      for (const f of fields) {
        if (!f.compute) continue;
        const computed = f.compute(narrow(next));
        if (next[f.name] !== computed) next = { ...next, [f.name]: computed };
      }
      return next;
    },
    [fields]
  );

  useEffect(() => {
    if (isOpen && initialValues) {
      // A field's defaultValue is a fallback for whatever the caller's
      // initialValues didn't set — most load-bearing for hidden fields
      // (e.g. an enum the UI no longer asks about), which would otherwise
      // submit as undefined and fail required/enum validation server-side.
      let seeded = initialValues;
      for (const f of fields) {
        if (f.defaultValue !== undefined && seeded[f.name] === undefined) {
          seeded = { ...seeded, [f.name]: f.defaultValue };
        }
      }
      setValues(applyComputedFields(seeded));
      setErrors({});
      setSubmitError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialValues]);

  const handleChange = useCallback(
    (name: string, value: FieldValue) => {
      setValues((prev) => applyComputedFields({ ...prev, [name]: value }));
      setErrors((prev) => ({ ...prev, [name]: '' }));
    },
    [applyComputedFields]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setSubmitError(null);

    // Basic required-field validation (Zod validation happens in the API)
    const newErrors: Record<string, string> = {};
    for (const f of fields) {
      if (f.showIf && !f.showIf(narrow(values))) continue;
      const isRequired = f.required || Boolean(f.requiredIf?.(narrow(values)));
      if (isRequired) {
        const v = values[f.name];
        if (v === undefined || v === '' || v === null) {
          newErrors[f.name] = `${f.label} is required`;
        }
      }
    }
    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      setSubmitting(false);
      return;
    }

    try {
      await onSubmit(values as Record<string, string | number | boolean>);
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Submission failed');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className={`fixed inset-0 z-50 flex bg-black/50 backdrop-blur-sm ${size === 'drawer' ? 'justify-end' : 'items-center justify-center p-4'}`}
      onClick={onClose}
    >
      <div
        className={`overflow-y-auto shadow-2xl ${SIZE_CLASS[size]}`}
        style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-main)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between border-b px-5 py-4"
          style={{ borderColor: 'var(--border-main)' }}
        >
          <h2 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
            {title}
          </h2>
          <button
            onClick={onClose}
            className="text-lg leading-none hover:opacity-70"
            style={{ color: 'var(--foreground-muted)' }}
          >
            ×
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="px-5 py-4 space-y-4">
          <div className="grid grid-cols-2 gap-4">
            {fields
              .filter((f) => !f.hidden && (!f.showIf || f.showIf(narrow(values))))
              .map((f) => (
                <div key={f.name} className={f.span === 'half' ? '' : 'col-span-2'}>
                  <Field
                    def={f.requiredIf ? { ...f, required: f.required || f.requiredIf(narrow(values)) } : f}
                    value={values[f.name]}
                    error={errors[f.name]}
                    onChange={(v) => handleChange(f.name, v)}
                  />
                </div>
              ))}
          </div>

          {children}

          {submitError && (
            <div
              className="rounded-xl px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger-text)', border: '1px solid color-mix(in srgb, var(--color-danger) 30%, transparent)' }}
            >
              {submitError}
            </div>
          )}

          {/* Footer */}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="form-btn-cancel cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="form-btn-save cursor-pointer disabled:opacity-50"
            >
              {submitting ? 'Saving...' : submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
