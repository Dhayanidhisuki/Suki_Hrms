/**
 * Fields of an uploaded document template — what the app read from the PDF
 * and where each value comes from.
 *
 * Left: the page as rendered, with every text line and image outlined. A
 * {{placeholder}} is picked up automatically; for a design that carries
 * sample data instead, the admin clicks a line, trims it to the sample text
 * (e.g. "Mr. Dhayanidhi S/O Shankar") and says which field it is. Clicking an
 * image marks it as the company logo.
 * Right: the field list — name, source, fixed text, editable at download.
 */

'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Checkbox, OverlayModal, Spinner, StatusBadge, useToast } from '@/components/ui';
import {
  FIXED_SOURCE,
  LOGO_SOURCE,
  PLACEHOLDER_SOURCES,
  placeholderKey,
  type TemplateField,
} from '@/lib/document-placeholder-sources';
import { Image as ImageIcon, RotateCcw, Trash2 } from 'lucide-react';

type Line = { id: string; page: number; text: string; x: number; y: number; w: number; size: number };
type Img = { id: string; page: number; x: number; y: number; w: number; h: number };
type Loaded = { fields: TemplateField[]; pages: { width: number; height: number }[]; lines: Line[]; images: Img[] };

const PLACEHOLDER_RE = /\{\{\s*([^{}]+?)\s*\}\}/g;

const uniqueKey = (base: string, taken: Set<string>) => {
  const root = placeholderKey(base) || 'field';
  let key = root;
  for (let n = 2; taken.has(key); n++) key = `${root}_${n}`;
  return key;
};

export default function TemplateFieldsEditor({
  versionId,
  fileName,
  onClose,
}: {
  versionId: number | null;
  fileName: string;
  onClose: () => void;
}) {
  const toast = useToast();
  const [data, setData] = useState<Loaded | null>(null);
  const [fields, setFields] = useState<TemplateField[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [picked, setPicked] = useState<Line | null>(null);
  // Which page of the template is shown (multi-page templates have a tab per page).
  const [pageIdx, setPageIdx] = useState(0);
  const [sample, setSample] = useState('');
  const [newSource, setNewSource] = useState('person.name');
  const [newLabel, setNewLabel] = useState('');
  const [imgW, setImgW] = useState(0);
  const imgBox = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    if (versionId == null) return;
    try {
      const res = await fetch(`/api/admin/document-templates/${versionId}/fields`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? `Load failed (${res.status})`);
      setData(j as Loaded);
      setFields((j as Loaded).fields);
      setDirty(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Load failed');
    }
  }, [versionId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-then-set on open
    void load();
  }, [load]);

  useEffect(() => {
    const el = imgBox.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setImgW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [data]);

  const page = data?.pages[pageIdx];
  const scale = page && imgW ? imgW / page.width : 0;
  const keys = useMemo(() => new Set(fields.map((f) => f.key)), [fields]);

  const update = (key: string, patch: Partial<TemplateField>) => {
    setFields((list) => list.map((f) => (f.key === key ? { ...f, ...patch } : f)));
    setDirty(true);
  };
  const removeField = (key: string) => {
    setFields((list) => list.filter((f) => f.key !== key));
    setDirty(true);
  };

  const pickLine = (l: Line) => {
    // A line that is just a placeholder is already a field — nothing to mark.
    setPicked(l);
    setSample(l.text.replace(PLACEHOLDER_RE, '').trim() ? l.text : '');
    setNewSource('person.name');
    setNewLabel('');
  };

  const addMarked = () => {
    if (!picked) return;
    const text = sample.trim();
    if (!text) return toast.error('Type the sample text this field replaces');
    if (!data?.lines.some((l) => l.text.includes(text))) return toast.error('That text is not on one line of the template — trim it to text from a single line');
    if (fields.some((f) => f.match === text)) return toast.error('That text is already a field');
    const src = PLACEHOLDER_SOURCES.find((s) => s.code === newSource);
    const label = newLabel.trim() || src?.label || 'Field';
    setFields((list) => [...list, { key: uniqueKey(label, keys), label, source: newSource, editable: true, match: text }]);
    setDirty(true);
    setPicked(null);
  };

  const markLogo = (img: Img) => {
    if (fields.some((f) => f.imageId === img.id)) return;
    setFields((list) => [
      ...list.filter((f) => !(f.source === LOGO_SOURCE && f.imageId)),
      { key: uniqueKey('company logo image', keys), label: 'Company logo', source: LOGO_SOURCE, editable: true, imageId: img.id },
    ]);
    setDirty(true);
  };

  const save = async () => {
    if (versionId == null) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/document-templates/${versionId}/fields`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? `Save failed (${res.status})`);
      setFields(j.fields);
      setDirty(false);
      toast.success('Template fields saved');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const reread = async () => {
    if (versionId == null) return;
    const res = await fetch(`/api/admin/document-templates/${versionId}/fields`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reset: true }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return toast.error(j.error ?? 'Could not read the PDF again');
    setFields(j.fields);
    setDirty(false);
    toast.success('Read again — fields detected from the PDF (a SUKI design is mapped in full)');
  };

  // Where each field sits on the page, for highlighting.
  const fieldBoxes = useMemo(() => {
    if (!data || !scale) return [];
    const out: { key: string; left: number; top: number; width: number; height: number }[] = [];
    for (const f of fields) {
      if (f.imageId) {
        const i = data.images.find((x) => x.id === f.imageId);
        if (i && i.page === pageIdx) out.push({ key: f.key, left: i.x * scale, top: (data.pages[pageIdx].height - i.y - i.h) * scale, width: i.w * scale, height: i.h * scale });
        continue;
      }
      for (const l of data.lines) {
        if (l.page !== pageIdx) continue;
        const hits: [number, number][] = [];
        if (f.match) {
          let at = l.text.indexOf(f.match);
          while (at >= 0) {
            hits.push([at, at + f.match.length]);
            at = l.text.indexOf(f.match, at + f.match.length);
          }
        } else {
          for (const m of l.text.matchAll(PLACEHOLDER_RE)) if (placeholderKey(m[1]) === f.key) hits.push([m.index!, m.index! + m[0].length]);
        }
        for (const [a, b] of hits) {
          const per = l.w / Math.max(1, l.text.length);
          out.push({ key: f.key, left: (l.x + a * per) * scale, top: (data.pages[pageIdx].height - l.y - l.size * 0.95) * scale, width: (b - a) * per * scale, height: l.size * 1.3 * scale });
        }
      }
    }
    return out;
  }, [data, fields, scale, pageIdx]);

  const open = versionId != null;
  return (
    <OverlayModal
      open={open}
      onClose={onClose}
      title="Template fields"
      subtitle={fileName}
      size="5xl"
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <Button size="sm" variant="ghost" onClick={reread} disabled={!data}>
            <RotateCcw className="mr-1 h-3.5 w-3.5" /> Read again
          </Button>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose}>
              Close
            </Button>
            <Button variant="primary" onClick={save} disabled={!dirty || saving}>
              {saving ? 'Saving…' : 'Save fields'}
            </Button>
          </div>
        </div>
      }
    >
      {error ? (
        <p className="text-sm text-[var(--color-danger)]">{error}</p>
      ) : !data ? (
        <div className="flex items-center gap-2 py-10 text-sm text-[var(--text-muted)]">
          <Spinner size={16} /> Reading the PDF…
        </div>
      ) : (
        <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          {/* Page with clickable lines / images */}
          <div className="min-w-0">
            {data.pages.length > 1 && (
              <div className="mb-2 flex flex-wrap gap-1.5" role="tablist" aria-label="Template pages">
                {data.pages.map((_, n) => (
                  <button
                    key={n}
                    type="button"
                    role="tab"
                    aria-selected={pageIdx === n}
                    onClick={() => {
                      setPageIdx(n);
                      setPicked(null);
                    }}
                    className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                      pageIdx === n ? 'border-[var(--primary)] bg-[var(--primary)] text-white' : 'border-[var(--border-main)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    Page {n + 1}
                  </button>
                ))}
              </div>
            )}
            <p className="mb-2 text-xs text-[var(--text-secondary)]">
              Click a line of sample text to make it a field, or an image to use it as the company logo. Fields are highlighted.
            </p>
            <div ref={imgBox} className="relative w-full overflow-hidden rounded-lg border border-[var(--border-main)] bg-white">
              {/* eslint-disable-next-line @next/next/no-img-element -- streamed PNG of the uploaded template */}
              <img src={`/api/admin/document-templates/${versionId}/page-image?page=${pageIdx}`} alt={`Template page ${pageIdx + 1}`} className="block w-full" />
              {scale > 0 &&
                data.images
                  .filter((i) => i.page === pageIdx)
                  .map((i) => (
                    <button
                      key={i.id}
                      type="button"
                      title="Use this image as the company logo"
                      onClick={() => markLogo(i)}
                      className="absolute border border-dashed border-[var(--primary)]/50 hover:bg-[var(--primary)]/10"
                      style={{ left: i.x * scale, top: (page!.height - i.y - i.h) * scale, width: i.w * scale, height: i.h * scale }}
                    />
                  ))}
              {scale > 0 &&
                data.lines
                  .filter((l) => l.page === pageIdx)
                  .map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      title={l.text}
                      onClick={() => pickLine(l)}
                      className={`absolute rounded-sm hover:bg-[var(--primary)]/10 hover:outline hover:outline-1 hover:outline-[var(--primary)] ${picked?.id === l.id ? 'outline outline-2 outline-[var(--primary)]' : ''}`}
                      style={{ left: l.x * scale - 1, top: (page!.height - l.y - l.size * 0.95) * scale, width: l.w * scale + 2, height: l.size * 1.3 * scale }}
                    />
                  ))}
              {fieldBoxes.map((b, n) => (
                <div
                  key={`${b.key}-${n}`}
                  className="pointer-events-none absolute rounded-sm"
                  style={{ ...b, background: 'color-mix(in srgb, var(--color-warning) 28%, transparent)', outline: '1px solid var(--color-warning)' }}
                />
              ))}
            </div>
          </div>

          {/* Field list */}
          <div className="min-w-0 space-y-3">
            {picked && (
              <div className="space-y-2 rounded-lg border border-[var(--primary)]/40 bg-[var(--bg-subtle)] p-3">
                <div className="text-xs font-semibold text-[var(--text-primary)]">Mark sample text as a field</div>
                <label className="block text-[11px] text-[var(--text-secondary)]">
                  Trim to the exact sample text it replaces
                  <input
                    value={sample}
                    onChange={(e) => setSample(e.target.value)}
                    className="mt-1 h-8 w-full rounded-md border border-[var(--border-main)] bg-[var(--bg-card)] px-2 text-xs text-[var(--text-primary)]"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block text-[11px] text-[var(--text-secondary)]">
                    Fill from
                    <select
                      value={newSource}
                      onChange={(e) => setNewSource(e.target.value)}
                      className="mt-1 h-8 w-full rounded-md border border-[var(--border-main)] bg-[var(--bg-card)] px-2 text-xs text-[var(--text-primary)]"
                    >
                      {PLACEHOLDER_SOURCES.filter((s) => s.code !== LOGO_SOURCE).map((s) => (
                        <option key={s.code} value={s.code}>
                          {s.group} · {s.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-[11px] text-[var(--text-secondary)]">
                    Field name (optional)
                    <input
                      value={newLabel}
                      onChange={(e) => setNewLabel(e.target.value)}
                      placeholder="e.g. Employee name"
                      className="mt-1 h-8 w-full rounded-md border border-[var(--border-main)] bg-[var(--bg-card)] px-2 text-xs text-[var(--text-primary)]"
                    />
                  </label>
                </div>
                <div className="flex justify-end gap-2">
                  <Button size="xs" variant="ghost" onClick={() => setPicked(null)}>
                    Cancel
                  </Button>
                  <Button size="xs" variant="primary" onClick={addMarked}>
                    Add field
                  </Button>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--text-primary)]">{fields.length} fields</span>
              {dirty && <StatusBadge tone="warning">Unsaved</StatusBadge>}
            </div>
            {fields.length === 0 && (
              <p className="rounded-lg border border-dashed border-[var(--border-main)] px-3 py-6 text-center text-xs text-[var(--text-muted)]">
                No fields yet. Type {'{{Employee Name}}'}-style placeholders into the design, or click sample text on the left.
              </p>
            )}
            <div className="max-h-[56vh] space-y-2 overflow-y-auto pr-1">
              {fields.map((f) => (
                <div key={f.key} className="space-y-1.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] p-2.5">
                  <div className="flex items-center gap-2">
                    <input
                      value={f.label}
                      onChange={(e) => update(f.key, { label: e.target.value })}
                      aria-label="Field name"
                      className="h-7 min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--border-main)] focus:border-[var(--primary)]"
                    />
                    <button
                      type="button"
                      onClick={() => removeField(f.key)}
                      title="Remove field"
                      className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--color-danger)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="truncate text-[11px] text-[var(--text-muted)]" title={f.match}>
                    {f.imageId ? (
                      <span className="inline-flex items-center gap-1">
                        <ImageIcon className="h-3 w-3" /> Replaces the image on the page
                      </span>
                    ) : f.match ? (
                      <>Replaces “{f.match}”</>
                    ) : (
                      <>Placeholder {'{{'}{f.label}{'}}'}</>
                    )}
                  </div>
                  {f.source !== LOGO_SOURCE && (
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={f.source}
                        onChange={(e) => update(f.key, { source: e.target.value })}
                        aria-label="Fill from"
                        className="h-7 min-w-0 flex-1 rounded-md border border-[var(--border-main)] bg-[var(--bg-card)] px-2 text-xs text-[var(--text-primary)]"
                      >
                        {PLACEHOLDER_SOURCES.filter((s) => s.code !== LOGO_SOURCE).map((s) => (
                          <option key={s.code} value={s.code}>
                            {s.group} · {s.label}
                          </option>
                        ))}
                      </select>
                      <Checkbox checked={f.editable} onChange={(v) => update(f.key, { editable: v })} label="Editable" />
                    </div>
                  )}
                  {f.source === LOGO_SOURCE && (
                    <div className="text-[11px] text-[var(--text-secondary)]">Prints the company logo uploaded above this table.</div>
                  )}
                  {f.source === FIXED_SOURCE && (
                    <input
                      value={f.fixed ?? ''}
                      onChange={(e) => update(f.key, { fixed: e.target.value })}
                      placeholder="Text printed on every document"
                      className="h-7 w-full rounded-md border border-[var(--border-main)] bg-[var(--bg-card)] px-2 text-xs text-[var(--text-primary)]"
                    />
                  )}
                </div>
              ))}
            </div>
            <p className="text-[11px] text-[var(--text-muted)]">
              Placeholders the app doesn’t recognise default to “Type at download”. Locked fields (Editable off) always print the HRMS value.
            </p>
          </div>
        </div>
      )}
    </OverlayModal>
  );
}
