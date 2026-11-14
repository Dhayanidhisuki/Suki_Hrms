'use client';

/**
 * Visual org chart — the hierarchy drawn as connected cards on a canvas,
 * rather than as the indented list the tree view gives.
 *
 * Layout is a plain tidy-tree pass done in one render: measure each subtree's
 * width bottom-up, then place nodes top-down centring every parent over its
 * children. It is deliberately not a graph library — the input is already a
 * tree, so the whole layout is ~40 lines and costs one pass per render, which
 * beats pulling in a dependency that would also have to be themed.
 *
 * Uses the app's design tokens (var(--bg-card), var(--border-main), etc.) so
 * it follows light/dark theme like every other page instead of staying a
 * fixed dark surface.
 */

import { useCallback, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Download, Eye, Maximize2, Minus, Plus } from 'lucide-react';
import { FilePreviewModal, useToast } from '@/components/ui';
import { empId } from '@/lib/employeeId';

export interface OrgNode {
  id: number;
  employeeCode: string;
  oldEmployeeCode?: string | null;
  firstName: string;
  lastName: string;
  designation: string | null;
  department: string | null;
  directReports: OrgNode[];
}

const NODE_W = 268;
const NODE_H = 96;
const H_GAP = 24;
const V_GAP = 64;

/** A laid-out node: the source node plus the box it occupies. */
interface Placed {
  node: OrgNode;
  x: number;
  y: number;
  children: Placed[];
}

/**
 * Department → chip colour. Hashed rather than configured so a new department
 * gets a stable colour without anyone maintaining a map, and the same
 * department is always the same colour across sessions.
 */
const CHIP_COLORS = [
  { bg: 'rgba(14,165,233,0.12)', fg: '#0369a1' }, // sky
  { bg: 'rgba(16,185,129,0.12)', fg: '#047857' }, // emerald
  { bg: 'rgba(245,158,11,0.14)', fg: '#b45309' }, // amber
  { bg: 'rgba(139,92,246,0.12)', fg: '#6d28d9' }, // violet
  { bg: 'rgba(236,72,153,0.12)', fg: '#be185d' }, // pink
  { bg: 'rgba(239,68,68,0.12)', fg: '#b91c1c' }, // red
  { bg: 'rgba(99,102,241,0.12)', fg: '#4338ca' }, // indigo
];

function chipColor(label: string) {
  let h = 0;
  for (let i = 0; i < label.length; i++) h = (h * 31 + label.charCodeAt(i)) >>> 0;
  return CHIP_COLORS[h % CHIP_COLORS.length];
}

function initials(first: string, last: string | null | undefined) {
  // last may be null/empty for single-name employees — charAt on null throws,
  // so fall back to the first-name initial only.
  return `${first.charAt(0)}${last?.charAt(0) ?? ''}`.toUpperCase();
}

export default function OrgChartCanvas({
  roots,
  collapsed,
  onToggle,
  onNodeAction,
}: {
  roots: OrgNode[];
  /** Ids whose children are hidden. Owned by the page so the tree and chart agree. */
  collapsed: Set<number>;
  onToggle: (id: number) => void;
  /** Opens the same edit affordance the other views use. */
  onNodeAction?: (node: OrgNode) => void;
}) {
  const [zoom, setZoom] = useState(1);
  const [downloading, setDownloading] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const pngName = `org-chart-${new Date().toISOString().slice(0, 10)}.png`;
  const viewportRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const toast = useToast();

  /** Bottom-up width measurement, then top-down placement. */
  const { placed, width, height, depth, count } = useMemo(() => {
    let maxDepth = 0;
    let nodeCount = 0;

    // Pure: it is called again from place(), so it must not touch the counters
    // (doing so double-counted every node and inflated the depth readout).
    const measure = (node: OrgNode, d: number): number => {
      const kids = collapsed.has(node.id) ? [] : node.directReports;
      if (kids.length === 0) return NODE_W;
      const total = kids.reduce((sum, k) => sum + measure(k, d + 1), 0) + H_GAP * (kids.length - 1);
      return Math.max(NODE_W, total);
    };

    const place = (node: OrgNode, left: number, d: number): Placed => {
      const kids = collapsed.has(node.id) ? [] : node.directReports;
      const subtreeW = measure(node, d);
      if (kids.length === 0) {
        return { node, x: left + (subtreeW - NODE_W) / 2, y: d * (NODE_H + V_GAP), children: [] };
      }
      let cursor = left;
      const children = kids.map((k) => {
        const kw = measure(k, d + 1);
        const p = place(k, cursor, d + 1);
        cursor += kw + H_GAP;
        return p;
      });
      // Centre the parent over the span its children actually occupy.
      const first = children[0];
      const last = children[children.length - 1];
      const x = (first.x + last.x) / 2;
      return { node, x, y: d * (NODE_H + V_GAP), children };
    };

    const countOnly = (node: OrgNode, d: number) => {
      nodeCount++;
      maxDepth = Math.max(maxDepth, d + 1);
      if (!collapsed.has(node.id)) node.directReports.forEach((k) => countOnly(k, d + 1));
    };
    roots.forEach((r) => countOnly(r, 0));

    let cursor = 0;
    const tops = roots.map((r) => {
      const w = measure(r, 0);
      const p = place(r, cursor, 0);
      cursor += w + H_GAP;
      return p;
    });

    return {
      placed: tops,
      width: Math.max(cursor - H_GAP, NODE_W),
      height: maxDepth * NODE_H + (maxDepth - 1) * V_GAP,
      depth: maxDepth,
      count: nodeCount,
    };
  }, [roots, collapsed]);

  const fit = useCallback(() => {
    const vp = viewportRef.current;
    if (!vp || width === 0) return;
    // A little padding so the outermost cards are not flush to the edge.
    setZoom(Math.min(1, Math.max(0.25, (vp.clientWidth - 48) / width)));
  }, [width]);

  /**
   * Rasterizes the full chart — not just the scrolled-into-view portion — as
   * a PNG. Captures the inner content node directly rather than the
   * scrollable viewport, so it is unaffected by the viewport's overflow
   * clipping or current scroll position.
   *
   * The node is captured at its natural (unzoomed) size: the on-screen CSS
   * `scale(zoom)` transform is cleared on the DOM node just before the
   * capture and restored right after, because html2canvas does not reliably
   * account for a CSS transform on the element it is asked to render —
   * capturing at zoom itself would either crop or mis-scale the output.
   * `scale: 2` (a html2canvas option, unrelated to the chart's own zoom)
   * is what actually controls the exported image's resolution.
   */
  const renderPng = useCallback(async (): Promise<Blob> => {
    const node = contentRef.current;
    if (!node) throw new Error('Nothing to export');
    const prevTransform = node.style.transform;
    try {
      node.style.transform = 'none';
      const html2canvas = (await import('html2canvas')).default;
      const bgColor = getComputedStyle(document.documentElement).getPropertyValue('--bg-subtle').trim() || '#f8fafc';
      const canvas = await html2canvas(node, {
        backgroundColor: bgColor,
        scale: 2,
        width,
        height,
        useCORS: true,
      });
      return await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to export chart'))), 'image/png'),
      );
    } finally {
      node.style.transform = prevTransform;
    }
  }, [width, height]);

  const handleDownload = useCallback(async () => {
    if (!contentRef.current || count === 0) return;
    setDownloading(true);
    try {
      const url = URL.createObjectURL(await renderPng());
      const link = document.createElement('a');
      link.href = url;
      link.download = pngName;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000); // Safari cancels the download if revoked at once
      toast.success('Org chart downloaded');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to export chart');
    } finally {
      setDownloading(false);
    }
  }, [count, renderPng, pngName, toast]);

  /** Flattened for rendering; connectors are drawn from each parent. */
  const all = useMemo(() => {
    const out: Placed[] = [];
    const walk = (p: Placed) => {
      out.push(p);
      p.children.forEach(walk);
    };
    placed.forEach(walk);
    return out;
  }, [placed]);

  return (
    <div className="overflow-hidden rounded-2xl border" style={{ borderColor: 'var(--border-main)' }}>
      {/* Canvas chrome */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
        style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)', borderBottom: '1px solid var(--border-main)' }}
      >
        <div className="flex items-center gap-2">
          <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--color-success)' }} />
          <span style={{ color: 'var(--text-primary)' }}>Live Hierarchy Canvas</span>
          <span style={{ color: 'var(--border-main)' }}>|</span>
          <span>{depth} Depth Level{depth === 1 ? '' : 's'}</span>
          <span style={{ color: 'var(--border-main)' }}>|</span>
          <span>{count} Node{count === 1 ? '' : 's'} Rendered</span>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden sm:inline">
            Hold <kbd className="rounded px-1 py-0.5" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }}>shift</kbd> + scroll to pan
          </span>
          <div className="flex items-center gap-0.5 rounded-lg border" style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-main)' }}>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.25, Math.round((z - 0.1) * 10) / 10))}
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-l-lg hover:opacity-70"
              style={{ color: 'var(--text-primary)' }}
              aria-label="Zoom out"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <span className="w-12 text-center tabular-nums" style={{ color: 'var(--text-primary)' }}>
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2, Math.round((z + 0.1) * 10) / 10))}
              className="flex h-7 w-7 cursor-pointer items-center justify-center hover:opacity-70"
              style={{ color: 'var(--text-primary)' }}
              aria-label="Zoom in"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={fit}
              className="flex h-7 cursor-pointer items-center gap-1 rounded-r-lg px-2 hover:opacity-70"
              style={{ color: 'var(--text-primary)' }}
              aria-label="Fit to width"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              <span>Fit</span>
            </button>
          </div>
          <button
            type="button"
            onClick={() => setPreviewing(true)}
            disabled={downloading || count === 0}
            className="flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 hover:opacity-70 disabled:cursor-not-allowed disabled:opacity-40"
            style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}
            aria-label="Preview chart as PNG"
          >
            <Eye className="h-3.5 w-3.5" />
            <span>Preview</span>
          </button>
          <button
            type="button"
            onClick={handleDownload}
            disabled={downloading || count === 0}
            className="flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 hover:opacity-70 disabled:cursor-not-allowed disabled:opacity-40"
            style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}
            aria-label="Download chart as PNG"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{downloading ? 'Exporting…' : 'Download'}</span>
          </button>
        </div>
      </div>

      {/* Scrollable canvas */}
      <div
        ref={viewportRef}
        className="relative overflow-auto"
        style={{ backgroundColor: 'var(--bg-subtle)', height: 'min(70vh, 720px)' }}
      >
        {count === 0 ? (
          <div className="flex h-full items-center justify-center text-sm" style={{ color: 'var(--text-muted)' }}>
            No hierarchy to display for the current filters.
          </div>
        ) : (
          <div
            style={{
              width: width * zoom + 48,
              height: height * zoom + 48,
              position: 'relative',
            }}
          >
            <div
              ref={contentRef}
              style={{
                transform: `scale(${zoom})`,
                transformOrigin: 'top left',
                width,
                height,
                position: 'absolute',
                top: 24,
                left: 24,
                backgroundColor: 'var(--bg-subtle)',
              }}
            >
              {/* Connectors first, so cards paint over the line ends. */}
              <svg
                width={width}
                height={height}
                className="pointer-events-none absolute inset-0"
                aria-hidden="true"
              >
                {all.flatMap((p) =>
                  p.children.map((c) => {
                    const startX = p.x + NODE_W / 2;
                    const startY = p.y + NODE_H;
                    const endX = c.x + NODE_W / 2;
                    const endY = c.y;
                    const midY = startY + V_GAP / 2;
                    return (
                      <path
                        key={`${p.node.id}-${c.node.id}`}
                        d={`M ${startX} ${startY} V ${midY} H ${endX} V ${endY}`}
                        fill="none"
                        stroke="var(--border-main)"
                        strokeWidth={1.5}
                      />
                    );
                  })
                )}
              </svg>

              {all.map((p) => {
                const { node } = p;
                const kids = node.directReports.length;
                const isCollapsed = collapsed.has(node.id);
                const dept = node.department;
                const color = dept ? chipColor(dept) : null;
                return (
                  <div
                    key={node.id}
                    className="absolute rounded-xl border p-3 shadow-sm"
                    style={{
                      left: p.x,
                      top: p.y,
                      width: NODE_W,
                      height: NODE_H,
                      backgroundColor: 'var(--bg-card)',
                      borderColor: 'var(--border-main)',
                    }}
                  >
                    <div className="flex items-start gap-2.5">
                      <div
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold"
                        style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }}
                      >
                        {initials(node.firstName, node.lastName)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {node.firstName} {node.lastName}
                        </p>
                        <p className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {node.designation ?? empId(node)}
                        </p>
                      </div>
                      {onNodeAction && (
                        <button
                          type="button"
                          onClick={() => onNodeAction(node)}
                          className="shrink-0 cursor-pointer rounded-full px-1.5 text-[13px] leading-none hover:opacity-70"
                          style={{ color: 'var(--primary)' }}
                          title={`Edit ${node.firstName} ${node.lastName}`}
                          aria-label={`Edit ${node.firstName} ${node.lastName}`}
                        >
                          •••
                        </button>
                      )}
                    </div>

                    <div className="mt-2 flex items-center gap-1.5">
                      {dept && color && (
                        <span
                          className="truncate rounded px-1.5 py-0.5 text-[10px] font-medium"
                          style={{ backgroundColor: color.bg, color: color.fg, maxWidth: 150 }}
                        >
                          {dept}
                        </span>
                      )}
                      {kids > 0 && (
                        <button
                          type="button"
                          onClick={() => onToggle(node.id)}
                          className="ml-auto flex shrink-0 cursor-pointer items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] tabular-nums hover:opacity-70"
                          style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }}
                          title={isCollapsed ? `Show ${kids} direct report${kids === 1 ? '' : 's'}` : 'Hide direct reports'}
                        >
                          {kids}
                          {isCollapsed ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
      {previewing && (
        <FilePreviewModal open onClose={() => setPreviewing(false)} title="Org chart" source={renderPng} fileName={pngName} />
      )}
    </div>
  );
}
