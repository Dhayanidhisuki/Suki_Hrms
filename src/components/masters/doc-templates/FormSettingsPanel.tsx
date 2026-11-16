/**
 * Settings of a form that keeps the system's layout (payslip, F&F statement,
 * passes, incentive register, No Due form, bank letter): the title, a note,
 * the footer note, and every printed label — renamed, or hidden where the row
 * or block is optional. The preview beside it draws the form with sample data.
 */

'use client';

import { useMemo } from 'react';
import { Eye, EyeOff, RotateCcw } from 'lucide-react';
import { Alert, Spinner } from '@/components/ui';
import type { FormContent } from '@/lib/doc-templates/content';
import { FORM_FIELDS, FORM_TITLES } from '@/lib/doc-templates/form-settings';
import { inputCls, inputStyle, labelCls, labelStyle } from './shared';

export default function FormSettingsPanel({ docType, content, onChange, onOpenPdf, uploadSupported, uploadActive, preview, previewError }: {
  docType: string;
  content: FormContent;
  onChange: (c: FormContent) => void;
  onOpenPdf: () => void;
  uploadSupported: boolean;
  /** An own designed PDF prints this form: the settings don't apply to it. */
  uploadActive: boolean;
  preview: string | null;
  previewError: string | null;
}) {
  const fields = FORM_FIELDS[docType] ?? [];
  const groups = useMemo(() => {
    const m = new Map<string, typeof fields>();
    for (const f of fields) m.set(f.group, [...(m.get(f.group) ?? []), f]);
    return [...m.entries()];
  }, [fields]);
  const hidden = new Set(content.hidden);
  const setLabel = (label: string, text: string) => {
    const labels = { ...content.labels };
    if (text.trim() && text.trim() !== label) labels[label] = text;
    else delete labels[label];
    onChange({ ...content, labels });
  };
  const toggle = (label: string) =>
    onChange({ ...content, hidden: hidden.has(label) ? content.hidden.filter((h) => h !== label) : [...content.hidden, label] });
  const changed = Object.keys(content.labels).length + content.hidden.length;

  return (
    <div className="grid items-start gap-4 2xl:grid-cols-[minmax(0,1fr)_440px]">
      <div className="space-y-4">
        {uploadActive ? (
          <Alert tone="warning">
            Your own designed PDF prints this form, so these settings don’t show on it. Deactivate it under{' '}
            <button type="button" className="underline" onClick={onOpenPdf}>Own designed PDF</button> to use the system layout with these settings.
          </Alert>
        ) : (
          <Alert tone="info">
            This form keeps the system’s layout and prints your Branding. Rename any label, hide the optional rows, add a note — the preview shows the result.
            {uploadSupported ? <> To print your own design instead, upload it under <button type="button" className="underline" onClick={onOpenPdf}>Own designed PDF</button>.</> : null}
          </Alert>
        )}

        <div className="grid gap-3 md:grid-cols-2">
          <label className="block">
            <span className={labelCls} style={labelStyle}>Title on the form</span>
            <input value={content.title} onChange={(e) => onChange({ ...content, title: e.target.value })} maxLength={150} placeholder={FORM_TITLES[docType] ?? 'The standard title'} className={inputCls} style={inputStyle} />
          </label>
          <label className="block">
            <span className={labelCls} style={labelStyle}>Footer note</span>
            <input value={content.footerNote} onChange={(e) => onChange({ ...content, footerNote: e.target.value })} maxLength={300} placeholder="The Branding footer note" className={inputCls} style={inputStyle} />
          </label>
          <label className="block md:col-span-2">
            <span className={labelCls} style={labelStyle}>Note printed on the form (optional)</span>
            <textarea value={content.note} onChange={(e) => onChange({ ...content, note: e.target.value })} maxLength={500} rows={2} placeholder="Queries about this payslip: payroll@yourcompany.com" className={inputCls} style={inputStyle} />
          </label>
        </div>

        {fields.length > 0 && (
          <div className="rounded-xl border" style={{ borderColor: 'var(--border-main)' }}>
            <div className="flex items-center justify-between border-b px-3 py-2" style={{ borderColor: 'var(--border-main)' }}>
              <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Labels on the form</span>
              {changed > 0 && (
                <button type="button" className="flex items-center gap-1 text-xs" style={{ color: 'var(--primary)' }} onClick={() => onChange({ ...content, labels: {}, hidden: [] })}>
                  <RotateCcw className="h-3.5 w-3.5" /> Back to the standard labels
                </button>
              )}
            </div>
            <div className="divide-y" style={{ borderColor: 'var(--border-main)' }}>
              {groups.map(([group, items]) => (
                <div key={group} className="px-3 py-2">
                  <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>{group}</div>
                  <div className="grid gap-x-4 gap-y-1.5 md:grid-cols-2">
                    {items.map((f) => {
                      const off = hidden.has(f.label);
                      return (
                        <div key={f.label} className="flex items-center gap-2">
                          <input
                            value={content.labels[f.label] ?? ''}
                            onChange={(e) => setLabel(f.label, e.target.value)}
                            placeholder={f.label}
                            maxLength={80}
                            disabled={off}
                            aria-label={`Label for ${f.label}`}
                            className={`${inputCls} py-1.5 text-xs disabled:opacity-50`}
                            style={inputStyle}
                          />
                          {f.hideable ? (
                            <button
                              type="button"
                              title={off ? 'Hidden — click to show' : 'Shown — click to hide'}
                              onClick={() => toggle(f.label)}
                              className="shrink-0 rounded p-1"
                              style={{ color: off ? 'var(--color-danger)' : 'var(--text-muted)' }}
                            >
                              {off ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                            </button>
                          ) : (
                            <span className="w-6 shrink-0" />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="rounded-xl border p-3 2xl:sticky 2xl:top-4" style={{ borderColor: 'var(--border-main)', background: 'var(--bg-subtle)' }}>
        <div className="mb-2 text-xs font-medium" style={{ color: 'var(--text-muted)' }}>Preview with sample data</div>
        {previewError && <Alert tone="warning">{previewError}</Alert>}
        {preview ? (
          <iframe src={`${preview}#toolbar=0&navpanes=0&view=FitH`} title="Form preview" className="h-[720px] w-full rounded border bg-white" style={{ borderColor: 'var(--border-main)' }} />
        ) : (
          <div className="flex h-[720px] items-center justify-center"><Spinner /></div>
        )}
      </div>
    </div>
  );
}
