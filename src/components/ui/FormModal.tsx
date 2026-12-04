'use client';

import { Fragment, useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import Field, { FieldDef, FieldValue } from './Field';
import ConfirmDialog from './ConfirmDialog';
import Icon from '@/components/layout/NavIcons';
import { FormSubmitError } from './formSubmitError';

/**
 * A field's effective grid width. Explicit span always wins. Otherwise it
 * depends on `layout`: 'single-column' (the original, default behavior —
 * every field spans both columns, so every existing FormModal caller across
 * the app renders unchanged) or 'two-column' (opt-in — textarea/repeater get
 * the room, everything else sits two-up).
 */
const effectiveSpan = (f: FieldDef, layout: 'single-column' | 'two-column'): 'half' | 'full' => {
  if (f.span) return f.span;
  if (layout === 'single-column') return 'full';
  return f.type === 'textarea' || f.type === 'repeater' || f.type === 'multiselect' ? 'full' : 'half';
};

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
  /** 'md' (default — centered ~512px modal) · 'lg' (centered, wider — for forms with many fields, or any 'two-column' layout) · 'drawer' (full-height panel sliding in from the right, for the largest forms). */
  size?: 'md' | 'lg' | 'drawer';
  /**
   * 'single-column' (default — every field spans both grid columns, exactly
   * the original behavior) · 'two-column' (opt-in — short fields sit side by
   * side, textarea/repeater stay full width, and `size` defaults to 'lg'
   * instead of 'md' unless overridden). Scoped so only callers that opt in
   * get the new layout; every other FormModal in the app is unaffected.
   */
  layout?: 'single-column' | 'two-column';
  /**
   * Extra "has unsaved changes" signal for state the modal can't see — e.g.
   * a file picker rendered in `children`. When true, a backdrop click or
   * Escape asks before discarding, exactly as an edited field would.
   */
  dirty?: boolean;
  /**
   * Opened from inside another overlay (e.g. an OverlayModal at z-60): 'nested'
   * stacks above it instead of rendering behind it. Default 'base' is unchanged.
   */
  layer?: 'base' | 'nested';
  /**
   * Called once, right after a specific field changes (before compute), with
   * that field's new value and the form's other current values — for a
   * one-time "suggest a value" prefill on a different, still-freely-editable
   * field (e.g. picking an Employee suggests their office/personal email,
   * but the admin can still type over it afterward). Unlike `compute`, the
   * returned value isn't reapplied on later unrelated changes, so it never
   * fights a manual edit. Return a partial values object to merge, or
   * nothing to leave the rest of the form untouched.
   */
  onFieldChange?: (
    name: string,
    value: string | number | boolean,
    values: Record<string, string | number | boolean | undefined>
  ) => Record<string, string | number | boolean | undefined> | void;
  /**
   * Opt-in: values to merge into the open form, applied each time `key`
   * changes — for a "fill from this" button the caller renders in a slot
   * (e.g. picking one of an employee's skill gaps). Merged like a user edit:
   * computed fields re-run and closing still asks before discarding.
   */
  patch?: { key: number; values: Record<string, FieldValue | undefined> };
  /** Opt-in: extra content drawn full width right after the named field. */
  fieldSlots?: Record<string, React.ReactNode>;
}

const SIZE_CLASS: Record<'md' | 'lg' | 'drawer', string> = {
  md: 'max-h-[min(90vh,calc(100dvh-2rem))] w-full max-w-lg rounded-2xl',
  lg: 'max-h-[min(90vh,calc(100dvh-2rem))] w-full max-w-2xl rounded-2xl',
  drawer: 'h-full w-full max-w-xl',
};

/** compute/showIf/requiredIf stay narrow-typed (see FieldDef) since no field's
 * predicate is meant to branch on a repeater's row array — this narrows the
 * form's internal wide `values` back down for those calls. */
const narrow = (v: Record<string, FieldValue | undefined>) => v as Record<string, string | number | boolean | undefined>;

/** Field value for "did the user change anything" purposes — undefined, null
 * and '' are all "empty", and a repeater compares by content. */
const normalize = (v: FieldValue | undefined) =>
  v === undefined || v === null || v === '' ? '' : typeof v === 'object' ? JSON.stringify(v) : v;

export default function FormModal({
  title,
  fields,
  initialValues,
  isOpen,
  onClose,
  onSubmit,
  submitLabel = 'Save',
  children,
  size,
  layout = 'single-column',
  dirty = false,
  layer = 'base',
  onFieldChange,
  patch,
  fieldSlots,
}: FormModalProps) {
  const effectiveSize = size ?? (layout === 'two-column' ? 'lg' : 'md');
  const [values, setValues] = useState<Record<string, FieldValue | undefined>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const fieldRefs = useRef<Record<string, HTMLDivElement | null>>({});
  // The submit-error box sits at the end of the scrolling field list, while
  // Save stays pinned in the footer — on a long form a refused save showed
  // its reason far below the fold and looked like nothing happened.
  // revealSubmitErrorRef is set right before an error that no field focus
  // will reveal, so the box is scrolled into view once it renders.
  const submitErrorRef = useRef<HTMLDivElement>(null);
  const revealSubmitErrorRef = useRef(false);
  useEffect(() => {
    if (!submitError || !revealSubmitErrorRef.current) return;
    revealSubmitErrorRef.current = false;
    submitErrorRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [submitError]);
  // What the form opened with (after defaults + computed fields) — the
  // baseline for "has anything changed" when the user tries to close.
  const [seeded, setSeeded] = useState<Record<string, FieldValue | undefined>>({});
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  // Mirrors `values` synchronously so handleChange can read the latest state
  // without the functional setState form — needed because onFieldChange may
  // itself call setState on the CALLER's component (e.g. to mirror a field
  // into local state). Calling that from inside setValues's updater trips
  // React's "Cannot update a component while rendering a different
  // component" check, since the updater runs as part of this component's
  // state-update pass. Reading/writing a ref outside setValues keeps
  // onFieldChange as a plain synchronous call from the event handler, which
  // is always safe.
  const valuesRef = useRef(values);
  useEffect(() => {
    valuesRef.current = values;
  }, [values]);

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

  const wasOpenRef = useRef(false);

  useEffect(() => {
    // Reset only on the closed→open transition. `initialValues` is commonly
    // passed as an inline object literal by callers, so it gets a new
    // reference on every render of the caller — including ones triggered by
    // this very modal's own onFieldChange callback updating the caller's
    // state. Resetting on every such reference change would wipe out
    // whatever the user just typed/selected while the modal stays open.
    const justOpened = isOpen && !wasOpenRef.current;
    wasOpenRef.current = isOpen;
    if (justOpened && initialValues) {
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
      const finalSeeded = applyComputedFields(seeded);
      setSeeded(finalSeeded);
      valuesRef.current = finalSeeded;
      setValues(finalSeeded);
      setErrors({});
      setSubmitError(null);
      setConfirmDiscard(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialValues]);

  // `patch`: merge the caller's values once per new key, only while open.
  const patchKeyRef = useRef(patch?.key);
  useEffect(() => {
    if (!patch || patch.key === patchKeyRef.current) return;
    patchKeyRef.current = patch.key;
    if (!isOpen) return;
    const next = applyComputedFields({ ...valuesRef.current, ...patch.values });
    valuesRef.current = next;
    setValues(next);
    setErrors((prev) => {
      const cleared = { ...prev };
      for (const k of Object.keys(patch.values)) cleared[k] = '';
      return cleared;
    });
  }, [patch, isOpen, applyComputedFields]);

  const handleChange = useCallback(
    (name: string, value: FieldValue) => {
      const merged = { ...valuesRef.current, [name]: value };
      const suggested = onFieldChange?.(name, value as string | number | boolean, narrow(merged));
      const next = applyComputedFields(suggested ? { ...merged, ...suggested } : merged);
      valuesRef.current = next;
      setValues(next);
      setErrors((prev) => ({ ...prev, [name]: '' }));
    },
    [applyComputedFields, onFieldChange]
  );

  const hasUnsavedChanges =
    dirty || fields.some((f) => normalize(values[f.name]) !== normalize(seeded[f.name]));

  // Every "close without saving" path (backdrop, ×, Cancel, Escape) goes
  // through here: a stray click on a half-filled form shouldn't wipe it.
  const requestClose = useCallback(() => {
    if (submitting) return;
    if (hasUnsavedChanges) setConfirmDiscard(true);
    else onClose();
  }, [submitting, hasUnsavedChanges, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      // While the discard prompt is up, Escape belongs to it (it closes the
      // prompt and returns to the form), not to the form itself.
      if (e.key === 'Escape' && !confirmDiscard) requestClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, confirmDiscard, requestClose]);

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
        if (v === undefined || v === '' || v === null || ((f.type === 'multiselect' || f.type === 'toggles') && Array.isArray(v) && v.length === 0)) {
          newErrors[f.name] = f.type === 'toggles' ? `Pick at least one: ${f.label}` : `${f.label} is required`;
        }
      }
    }
    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      setSubmitting(false);
      // Focus the first invalid field in field-list order, not object-key
      // order (insertion order isn't guaranteed to match visually).
      const firstInvalid = fields.find((f) => newErrors[f.name])?.name;
      if (firstInvalid) {
        const el = fieldRefs.current[firstInvalid];
        el?.querySelector<HTMLElement>('input, select, textarea, button')?.focus();
      }
      return;
    }

    try {
      await onSubmit(values as Record<string, string | number | boolean>);
      onClose();
    } catch (err) {
      if (err instanceof FormSubmitError) {
        // Each server message goes under its own field; the summary names them
        // (by label) so the user knows what to fix without guessing.
        const onForm = fields.filter((f) => err.fieldErrors[f.name]);
        const notOnForm = Object.keys(err.fieldErrors).filter((k) => !fields.some((f) => f.name === k));
        setErrors((prev) => ({ ...prev, ...Object.fromEntries(onForm.map((f) => [f.name, `${f.label} ${err.fieldErrors[f.name]}`])) }));
        const parts = [
          ...onForm.map((f) => `${f.label} ${err.fieldErrors[f.name]}`),
          ...notOnForm.map((k) => `${k} ${err.fieldErrors[k]}`),
        ];
        // Focusing the first named field scrolls it into view; with no such
        // field on screen, bring the summary into view instead.
        const first = onForm[0]?.name;
        const target = first ? fieldRefs.current[first]?.querySelector<HTMLElement>('input, select, textarea, button') : null;
        if (target) target.focus();
        else revealSubmitErrorRef.current = true;
        setSubmitError(`Please correct: ${parts.join('; ')}`);
      } else {
        revealSubmitErrorRef.current = true;
        setSubmitError(err instanceof Error ? err.message : 'Submission failed');
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen || typeof document === 'undefined') return null;

  // Rendered at the document root, not where the caller sits in the tree.
  // Callers commonly live inside a `.card` (isolation: isolate) or another
  // positioned/transformed container, which would trap this `fixed` overlay
  // in that stacking context — the Topbar (z-40) and any later card then
  // paint OVER the dialog, hiding its title; and a transformed ancestor
  // would position it against that box instead of the viewport.
  return createPortal(
    <div
      className={`fixed inset-0 ${layer === 'nested' ? 'z-[70]' : 'z-50'} flex bg-black/50 backdrop-blur-sm ${effectiveSize === 'drawer' ? 'justify-end' : 'items-center justify-center p-4'}`}
      onClick={requestClose}
    >
      <div
        className={`flex flex-col overflow-hidden shadow-2xl ${SIZE_CLASS[effectiveSize]}`}
        style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-main)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header — stays put; only the field list scrolls on short screens */}
        <div
          className="flex shrink-0 items-center justify-between border-b px-5 py-4"
          style={{ borderColor: 'var(--border-main)' }}
        >
          <h2 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
            {title}
          </h2>
          <button
            type="button"
            onClick={requestClose}
            className="leading-none hover:opacity-70"
            style={{ color: 'var(--text-muted)' }}
            aria-label="Close"
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {fields
              .filter((f) => !f.hidden && (!f.showIf || f.showIf(narrow(values))))
              .map((f, i, shown) => (
                <Fragment key={f.name}>
                  {f.section && f.section !== shown[i - 1]?.section && (
                    <div className={`sm:col-span-2 ${i > 0 ? 'mt-2 border-t pt-4' : ''}`} style={{ borderColor: 'var(--border-main)' }}>
                      <h3 className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--primary)' }}>{f.section}</h3>
                    </div>
                  )}
                  <div
                    data-field={f.name}
                    ref={(el) => {
                      fieldRefs.current[f.name] = el;
                    }}
                    className={effectiveSpan(f, layout) === 'full' ? 'sm:col-span-2' : ''}
                  >
                    <Field
                      def={f.requiredIf ? { ...f, required: f.required || f.requiredIf(narrow(values)) } : f}
                      value={values[f.name]}
                      error={errors[f.name]}
                      onChange={(v) => handleChange(f.name, v)}
                    />
                  </div>
                  {fieldSlots?.[f.name] != null && <div className="sm:col-span-2">{fieldSlots[f.name]}</div>}
                </Fragment>
              ))}
          </div>

          {children}

          {submitError && (
            <div
              ref={submitErrorRef}
              role="alert"
              className="rounded-xl px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger-text)', border: '1px solid color-mix(in srgb, var(--color-danger) 30%, transparent)' }}
            >
              {submitError}
            </div>
          )}
          </div>

          {/* Footer — pinned below the scrolling fields so Cancel / Save are
              always reachable, even when the form is taller than the screen */}
          <div className="flex shrink-0 justify-end gap-2 px-5 pb-4 pt-2">
            <button
              type="button"
              onClick={requestClose}
              className="form-btn-cancel cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              data-form-action="submit"
              disabled={submitting}
              className="form-btn-save cursor-pointer disabled:opacity-50"
            >
              {submitting ? 'Saving...' : submitLabel}
            </button>
          </div>
        </form>

        <ConfirmDialog
          title="Discard unsaved changes?"
          message="You have changes in this form that haven't been saved. Close it and lose them?"
          confirmLabel="Discard"
          cancelLabel="Keep editing"
          isOpen={confirmDiscard}
          onConfirm={onClose}
          onClose={() => setConfirmDiscard(false)}
        />
      </div>
    </div>,
    document.body
  );
}
