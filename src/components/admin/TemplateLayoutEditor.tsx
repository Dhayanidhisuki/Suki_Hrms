/**
 * Visual layout editor for flat/image PDF templates.
 *
 * The admin sees page 1 of the uploaded template, picks a field from the
 * palette and drags a box where that value should print (or moves/resizes an
 * existing box). The saved cells (PDF points, origin bottom-left) are what the
 * generator draws into — see src/lib/document-template-layout.ts. Salary-table
 * rows are drawn once (row 1) and repeated by the "rows" + "row height" values.
 */

'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, OverlayModal, useConfirm, useToast } from '@/components/ui';
import {
  expandLayout,
  type LayoutCell,
  type LayoutFieldDef,
  type TemplateLayout,
} from '@/lib/document-template-layout';
import { SUKI_PAYSLIP_LAYOUT } from '@/lib/payroll/payslip-template-layout';

const DISPLAY_W = 700;
const MIN_PT = 6;

const SAMPLE: Record<string, string> = {
  month: 'SEPTEMBER - 2026',
  companyName: 'Suki Software Solutions',
  employeeName: 'Anand Kumar R',
  employeeCode: 'E001',
  department: 'Development',
  designation: 'Software Engineer',
  dateOfJoining: '20-05-2026',
  uanNumber: '100200300400',
  esiNumber: '1234567890',
  pfNumber: 'TN/MAS/0001',
  bankName: 'IDFC',
  bankAccountNo: '10279504483',
  generatedDate: '30-09-2026',
  workingDays: '30',
  payDays: '29',
  lopDays: '1',
  fixedGross: '45,000.00',
  grossEarnings: '45,000.00',
  totalDeductions: '12,097.00',
  netSalary: '32,903.00',
  netSalaryWords: 'Rupees Thirty Two Thousand Nine Hundred and Three only',
  earn_1_name: 'Basic',
  earn_1_fixed: '22,500.00',
  earn_1_pay: '22,500.00',
  ded_1_name: 'PF',
  ded_1_amt: '2,700.00',
};

type Drag =
  | { kind: 'draw'; startX: number; startY: number }
  | { kind: 'move'; name: string; dx: number; dy: number }
  | { kind: 'resize'; name: string }
  | null;

interface Props {
  versionId: number | null;
  fileName: string;
  /** False when editing a non-active version — the layout is stored but no
   *  document uses it until the version is activated. */
  isActive: boolean;
  onClose: () => void;
  onSaved: () => void;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export default function TemplateLayoutEditor({ versionId, fileName, isActive, onClose, onSaved }: Props) {
  const toast = useToast();
  const { confirm } = useConfirm();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag>(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [fields, setFields] = useState<LayoutFieldDef[]>([]);
  const [page, setPage] = useState<{ w: number; h: number } | null>(null);
  const [cells, setCells] = useState<LayoutCell[]>([]);
  const [table, setTable] = useState<{ count: number; pitch: number }>({ count: 8, pitch: 18 });
  const [armed, setArmed] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [showSample, setShowSample] = useState(true);

  const scale = page ? DISPLAY_W / page.w : 1;
  const displayH = page ? page.h * scale : 0;

  // Load the saved layout + field catalog, then render page 1 of the PDF.
  useEffect(() => {
    if (versionId == null) return;
    let cancelled = false;
    (async () => {
      try {
        const [layoutRes, fileRes] = await Promise.all([
          fetch(`/api/admin/document-templates/${versionId}/layout`),
          fetch(`/api/admin/document-templates/${versionId}/file`),
        ]);
        if (!layoutRes.ok) throw new Error((await layoutRes.json().catch(() => ({}))).error || 'Could not load layout');
        if (!fileRes.ok) throw new Error('Could not load the template PDF');
        const meta = (await layoutRes.json()) as { layout: TemplateLayout | null; fields: LayoutFieldDef[] };
        const data = new Uint8Array(await fileRes.arrayBuffer());

        const pdfjs = await import('pdfjs-dist');
        pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
        const pdf = await pdfjs.getDocument({ data }).promise;
        const pg = await pdf.getPage(1);
        const base = pg.getViewport({ scale: 1 });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const vp = pg.getViewport({ scale: (DISPLAY_W / base.width) * dpr });
        const canvas = canvasRef.current;
        if (cancelled || !canvas) return;
        canvas.width = vp.width;
        canvas.height = vp.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas not available');
        await pg.render({ canvasContext: ctx, viewport: vp }).promise;
        if (cancelled) return;

        setPage({ w: base.width, h: base.height });
        setFields(meta.fields);
        if (meta.layout) {
          setCells(meta.layout.cells);
          if (meta.layout.table) setTable(meta.layout.table);
        }
      } catch (err) {
        if (!cancelled) toast.error(err instanceof Error ? err.message : 'Failed to open the editor');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [versionId, toast]);

  const fieldByName = useMemo(() => new Map(fields.map((f) => [f.name, f])), [fields]);
  const placed = useMemo(() => new Set(cells.map((c) => c.name)), [cells]);
  const groups = useMemo(() => {
    const out = new Map<string, LayoutFieldDef[]>();
    for (const f of fields) out.set(f.group, [...(out.get(f.group) ?? []), f]);
    return [...out.entries()];
  }, [fields]);
  const hasRowCells = cells.some((c) => /^(earn|ded|leave)_1_/.test(c.name));
  const ghosts = useMemo(() => {
    if (!hasRowCells) return [];
    const all = expandLayout({ v: 1, cells, table });
    const real = new Set(cells.map((c) => c.name));
    return all.filter((c) => !real.has(c.name));
  }, [cells, table, hasRowCells]);

  const sel = cells.find((c) => c.name === selected) ?? null;
  const patch = useCallback((name: string, p: Partial<LayoutCell>) => {
    setCells((cs) => cs.map((c) => (c.name === name ? { ...c, ...p } : c)));
  }, []);

  const toPt = (e: React.PointerEvent) => {
    const r = overlayRef.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / scale, y: page!.h - (e.clientY - r.top) / scale };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (!page) return;
    const p = toPt(e);
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-cell]');
    const handle = (e.target as HTMLElement).dataset.handle;
    overlayRef.current!.setPointerCapture(e.pointerId);
    if (armed) {
      drag.current = { kind: 'draw', startX: p.x, startY: p.y };
      setDraft({ x: p.x, y: p.y, w: 0, h: 0 });
    } else if (target && handle) {
      drag.current = { kind: 'resize', name: target.dataset.cell! };
    } else if (target) {
      const c = cells.find((x) => x.name === target.dataset.cell)!;
      setSelected(c.name);
      drag.current = { kind: 'move', name: c.name, dx: p.x - c.x, dy: p.y - c.y };
    } else {
      setSelected(null);
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !page) return;
    const p = toPt(e);
    if (d.kind === 'draw') {
      setDraft({ x: Math.min(d.startX, p.x), y: Math.min(d.startY, p.y), w: Math.abs(p.x - d.startX), h: Math.abs(p.y - d.startY) });
    } else if (d.kind === 'move') {
      patch(d.name, { x: round1(p.x - d.dx), y: round1(p.y - d.dy) });
    } else {
      const c = cells.find((x) => x.name === d.name);
      if (c) patch(d.name, { w: round1(Math.max(MIN_PT, p.x - c.x)), h: round1(Math.max(MIN_PT, c.y + c.h - p.y)), y: round1(Math.min(p.y, c.y + c.h - MIN_PT)) });
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (overlayRef.current?.hasPointerCapture(e.pointerId)) overlayRef.current.releasePointerCapture(e.pointerId);
    if (d?.kind !== 'draw' || !armed || !draft) return;
    const def = fieldByName.get(armed);
    // A plain click (no drag) drops a default-size box centred on the click.
    const box = draft.w < MIN_PT || draft.h < MIN_PT ? { x: draft.x, y: draft.y - 6.5, w: 90, h: 13 } : draft;
    const cell: LayoutCell = {
      name: armed,
      x: round1(box.x),
      y: round1(box.y),
      w: round1(box.w),
      h: round1(box.h),
      align: def?.defaultAlign ?? 'left',
      size: 8,
      bold: false,
      cover: false,
    };
    setCells((cs) => [...cs.filter((c) => c.name !== armed), cell]);
    setSelected(armed);
    setArmed(null);
    setDraft(null);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!sel || (e.target as HTMLElement).tagName === 'INPUT' || (e.target as HTMLElement).tagName === 'SELECT') return;
    const step = e.shiftKey ? 2 : 0.5;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      setCells((cs) => cs.filter((c) => c.name !== sel.name));
      setSelected(null);
    } else if (e.key === 'ArrowLeft') patch(sel.name, { x: round1(sel.x - step) });
    else if (e.key === 'ArrowRight') patch(sel.name, { x: round1(sel.x + step) });
    else if (e.key === 'ArrowUp') patch(sel.name, { y: round1(sel.y + step) });
    else if (e.key === 'ArrowDown') patch(sel.name, { y: round1(sel.y - step) });
    else return;
    e.preventDefault();
  };

  const loadPreset = async () => {
    if (cells.length) {
      const ok = await confirm({
        title: 'Replace current boxes?',
        message: 'This replaces the boxes you have drawn with the SUKI payslip preset.',
        confirmLabel: 'Replace',
        tone: 'danger',
      });
      if (!ok) return;
    }
    setCells(SUKI_PAYSLIP_LAYOUT.cells);
    if (SUKI_PAYSLIP_LAYOUT.table) setTable(SUKI_PAYSLIP_LAYOUT.table);
    setSelected(null);
  };

  const save = async () => {
    if (versionId == null) return;
    setSaving(true);
    try {
      const layout: TemplateLayout = { v: 1, cells, ...(hasRowCells ? { table } : {}) };
      const res = await fetch(`/api/admin/document-templates/${versionId}/layout`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ layout: cells.length ? layout : null }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Save failed (${res.status})`);
      if (isActive) {
        toast.success('Layout saved — new documents use it immediately');
      } else {
        toast.success('Layout saved. This version is inactive — activate it to apply the layout.');
      }
      onSaved();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const box = (c: { x: number; y: number; w: number; h: number }) => ({
    left: c.x * scale,
    top: (page!.h - c.y - c.h) * scale,
    width: c.w * scale,
    height: c.h * scale,
  });

  const inputCls =
    'h-8 w-full rounded-md border border-[var(--border-main)] bg-[var(--bg-card)] px-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--primary)]';

  return (
    <OverlayModal open={versionId != null} onClose={onClose} title={`Template layout — ${fileName}`} size="5xl">
      <div className="flex flex-col gap-3 lg:flex-row" onKeyDown={onKeyDown} tabIndex={-1}>
        {/* Palette + properties */}
        <div className="w-full shrink-0 space-y-3 lg:w-64">
          {!isActive && (
            <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-medium leading-4 text-amber-800">
              This version is not active — saving stores the layout, but generated documents still use the active version.
              Activate it from the version list to apply this layout.
            </p>
          )}
          <p className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-[11px] leading-4 text-[var(--text-secondary)]">
            Pick a field, then drag a box on the page where its value should print. Drag a box to move it, pull the corner to
            resize. Tick <b>Cover old text</b> if the PDF already shows a value or label there.
          </p>

          <div className="max-h-[34vh] space-y-2 overflow-y-auto pr-1">
            {groups.map(([group, list]) => (
              <div key={group}>
                <div className="mb-1 text-[10px] font-bold uppercase tracking-wide text-[var(--text-muted)]">{group}</div>
                <div className="flex flex-col gap-1">
                  {list.map((f) => {
                    const isPlaced = placed.has(f.name);
                    const isArmed = armed === f.name;
                    return (
                      <button
                        key={f.name}
                        type="button"
                        onClick={() => {
                          if (isPlaced && !isArmed) {
                            setSelected(f.name);
                            setArmed(null);
                          } else {
                            setArmed(isArmed ? null : f.name);
                          }
                        }}
                        className={`flex items-center justify-between rounded-md border px-2 py-1 text-left text-xs transition-colors ${
                          isArmed
                            ? 'border-[var(--primary)] bg-[var(--primary-soft,rgba(37,99,235,0.1))] text-[var(--primary)]'
                            : selected === f.name
                              ? 'border-orange-400 bg-orange-50 text-[var(--text-primary)]'
                              : 'border-[var(--border-main)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <span className="truncate">{f.label}</span>
                        <span className="ml-2 shrink-0 text-[10px]">{isArmed ? 'draw…' : isPlaced ? '✓' : ''}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {hasRowCells && (
            <div className="rounded-lg border border-[var(--border-main)] p-2">
              <div className="mb-1 text-[10px] font-bold uppercase tracking-wide text-[var(--text-muted)]">Salary table rows</div>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-[10px] text-[var(--text-muted)]">
                  Rows
                  <input
                    type="number" step="any"
                    min={1}
                    max={40}
                    value={table.count}
                    onChange={(e) => setTable((t) => ({ ...t, count: Math.max(1, Math.min(40, Number(e.target.value) || 1)) }))}
                    className={inputCls}
                  />
                </label>
                <label className="text-[10px] text-[var(--text-muted)]">
                  Row height (pt)
                  <input
                    type="number"
                    step={0.1}
                    min={4}
                    value={table.pitch}
                    onChange={(e) => setTable((t) => ({ ...t, pitch: Math.max(4, Number(e.target.value) || 4) }))}
                    className={inputCls}
                  />
                </label>
              </div>
              <p className="mt-1 text-[10px] text-[var(--text-muted)]">Draw row 1 only — dashed boxes show the repeats.</p>
            </div>
          )}

          {sel && (
            <div className="space-y-2 rounded-lg border border-orange-300 bg-orange-50/50 p-2">
              <div className="text-xs font-semibold text-[var(--text-primary)]">{fieldByName.get(sel.name)?.label ?? sel.name}</div>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-[10px] text-[var(--text-muted)]">
                  Font size
                  <input
                    type="number"
                    min={4}
                    max={40}
                    step={0.5}
                    value={sel.size ?? 8}
                    onChange={(e) => patch(sel.name, { size: Math.max(4, Math.min(40, Number(e.target.value) || 8)) })}
                    className={inputCls}
                  />
                </label>
                <label className="text-[10px] text-[var(--text-muted)]">
                  Align
                  <select
                    value={sel.align ?? 'left'}
                    onChange={(e) => patch(sel.name, { align: e.target.value as LayoutCell['align'] })}
                    className={inputCls}
                  >
                    <option value="left">Left</option>
                    <option value="center">Center</option>
                    <option value="right">Right</option>
                  </select>
                </label>
              </div>
              <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                <input type="checkbox" checked={sel.bold === true} onChange={(e) => patch(sel.name, { bold: e.target.checked })} />
                Bold
              </label>
              <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                <input type="checkbox" checked={sel.cover === true} onChange={(e) => patch(sel.name, { cover: e.target.checked })} />
                Cover old text (white box)
              </label>
              <Button
                size="xs"
                variant="ghost"
                onClick={() => {
                  setCells((cs) => cs.filter((c) => c.name !== sel.name));
                  setSelected(null);
                }}
              >
                Remove box
              </Button>
            </div>
          )}
        </div>

        {/* Page */}
        <div className="min-w-0 flex-1">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <input type="checkbox" checked={showSample} onChange={(e) => setShowSample(e.target.checked)} />
              Show sample values
            </label>
            <div className="ml-auto flex gap-2">
              <Button size="xs" variant="ghost" onClick={loadPreset}>
                SUKI payslip preset
              </Button>
              <Button
                size="xs"
                variant="ghost"
                onClick={() => {
                  setCells([]);
                  setSelected(null);
                }}
              >
                Clear all
              </Button>
            </div>
          </div>

          <div className="max-h-[62vh] overflow-auto rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] p-2">
            {loading && <div className="p-6 text-sm text-[var(--text-muted)]">Loading template…</div>}
            <div className="relative mx-auto bg-white" style={{ width: DISPLAY_W, height: displayH || undefined }}>
              <canvas ref={canvasRef} style={{ width: DISPLAY_W, height: displayH || undefined }} className="block" />
              {page && (
                <div
                  ref={overlayRef}
                  className={`absolute inset-0 touch-none select-none ${armed ? 'cursor-crosshair' : 'cursor-default'}`}
                  onPointerDown={onPointerDown}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp}
                >
                  {ghosts.map((g) => (
                    <div
                      key={g.name}
                      style={{ ...box(g), fontSize: (g.size ?? 8) * scale }}
                      className="pointer-events-none absolute overflow-hidden border border-dashed border-blue-300 text-blue-300"
                    />
                  ))}
                  {cells.map((c) => {
                    const isSel = selected === c.name;
                    return (
                      <div
                        key={c.name}
                        data-cell={c.name}
                        title={fieldByName.get(c.name)?.label ?? c.name}
                        style={{
                          ...box(c),
                          fontSize: (c.size ?? 8) * scale,
                          fontFamily: 'Times New Roman, serif',
                          fontWeight: c.bold ? 700 : 400,
                          textAlign: c.align ?? 'left',
                          lineHeight: `${c.h * scale}px`,
                        }}
                        className={`absolute cursor-move overflow-hidden whitespace-nowrap border px-[2px] ${
                          isSel ? 'z-10 border-orange-500 bg-orange-200/40' : 'border-blue-500 bg-blue-200/30'
                        } ${c.cover ? 'bg-white/70' : ''}`}
                      >
                        <span className="text-black">{showSample ? (SAMPLE[c.name] ?? '') : (fieldByName.get(c.name)?.label ?? c.name)}</span>
                        {isSel && (
                          <span
                            data-handle="1"
                            className="absolute bottom-0 right-0 h-2 w-2 cursor-nwse-resize bg-orange-500"
                          />
                        )}
                      </div>
                    );
                  })}
                  {draft && (
                    <div style={box(draft)} className="pointer-events-none absolute border border-dashed border-orange-500 bg-orange-200/30" />
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="mt-3 flex items-center justify-between gap-2">
        <span className="text-[11px] text-[var(--text-muted)]">
          {cells.length} box{cells.length === 1 ? '' : 'es'} placed · arrow keys nudge the selected box (Shift = faster)
        </span>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save} disabled={saving || loading}>
            {saving ? 'Saving…' : 'Save layout'}
          </Button>
        </div>
      </div>
    </OverlayModal>
  );
}
