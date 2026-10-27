'use client';

/**
 * Per-user show / hide for dashboard cards and charts.
 *
 * Every KPI card and chart on the three Dashboard overviews carries a small
 * "−" button; hiding one moves it into a "Hidden" tray at the top of its
 * section, where "+" brings it back. The choice is the viewer's own, kept in
 * browser storage (a convenience, not a setting — clearing site data simply
 * shows everything again), and shared live by every overview tab.
 *
 * Ids are `<scope>:<title>` where the scope is the page/section
 * (HideScope), so the same chart title on two sections stays independent.
 */

import { createContext, isValidElement, useCallback, useContext, useMemo, useState, useSyncExternalStore, type ComponentProps, type ReactNode } from 'react';
import { Minus, Plus, EyeOff, Table2 } from 'lucide-react';
import { DrillDialog, type DrillColumn, type DrillState } from '@/components/dashboard/drill/DrillDialog';
import { KPICard } from '@/components/ui';
import { ModuleKpiRow, type ModuleKpiItem } from '@/components/ui/ModuleKpiRow';
import { ReportChartCard } from '@/components/ui/ReportCharts';

interface HiddenEntry {
  id: string;
  title: string;
}

const STORAGE_KEY = 'hrms.dashboard.hidden.v1';
const EVENT = 'hrms-dashboard-hidden';
const EMPTY: HiddenEntry[] = [];

let cacheRaw: string | null | undefined;
let cacheVal: HiddenEntry[] = EMPTY;

function read(): HiddenEntry[] {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return EMPTY;
  }
  if (raw === cacheRaw) return cacheVal;
  cacheRaw = raw;
  try {
    const parsed = raw ? JSON.parse(raw) : [];
    cacheVal = Array.isArray(parsed) ? parsed.filter((e) => e && typeof e.id === 'string') : EMPTY;
  } catch {
    cacheVal = EMPTY;
  }
  return cacheVal;
}

function write(next: HiddenEntry[]) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* storage blocked — the change just won't persist */
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  window.addEventListener('storage', cb);
  window.addEventListener(EVENT, cb);
  return () => {
    window.removeEventListener('storage', cb);
    window.removeEventListener(EVENT, cb);
  };
}

export function useHiddenPanels() {
  const hidden = useSyncExternalStore(subscribe, read, () => EMPTY);
  const ids = useMemo(() => new Set(hidden.map((e) => e.id)), [hidden]);
  const hide = useCallback((id: string, title: string) => {
    const cur = read();
    if (!cur.some((e) => e.id === id)) write([...cur, { id, title }]);
  }, []);
  const show = useCallback((id: string) => write(read().filter((e) => e.id !== id)), []);
  const showAll = useCallback((prefix: string) => write(read().filter((e) => !e.id.startsWith(prefix))), []);
  return { hidden, isHidden: (id: string) => ids.has(id), hide, show, showAll };
}

const ScopeContext = createContext('dashboard');
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- rows differ per card
type AnyDrill = DrillState<any>;
const DrillContext = createContext<(s: AnyDrill) => void>(() => {});

/**
 * Names the page/section the cards inside belong to, shows its Hidden tray,
 * and hosts the drill-down dialog its KPI cards and charts open.
 */
export function HideScope({ scope, children }: { scope: string; children: ReactNode }) {
  const [drill, setDrill] = useState<AnyDrill | null>(null);
  return (
    <ScopeContext.Provider value={scope}>
      <DrillContext.Provider value={setDrill}>
        <HiddenTray scope={scope} />
        {children}
        <DrillDialog state={drill} onClose={() => setDrill(null)} />
      </DrillContext.Provider>
    </ScopeContext.Provider>
  );
}

/** Opens the scope's drill-down dialog. */
export function useOpenDrill() {
  return useContext(DrillContext);
}

const humanize = (k: string) => k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());

/**
 * A chart's own dataset as table rows: every primitive field of its `data`
 * prop (colour / sort keys dropped), x-axis first, values formatted the way
 * the chart's tooltip formats them.
 */
function chartTable(title: string, child: ReactNode): AnyDrill | null {
  if (!isValidElement(child)) return null;
  const props = child.props as Record<string, unknown>;
  const data = props.data;
  if (!Array.isArray(data) || data.length === 0 || typeof data[0] !== 'object' || data[0] === null) return null;
  const first = data[0] as Record<string, unknown>;
  const keys = Object.keys(first).filter((k) => k !== 'color' && k !== 'sort' && ['string', 'number'].includes(typeof first[k]));
  if (!keys.length) return null;
  const x = String(props.xKey ?? props.labelKey ?? (keys.includes('name') ? 'name' : keys[0]));
  const ordered = [x, ...keys.filter((k) => k !== x)];
  const fmt = props.valueFormatter as ((v: number) => string) | undefined;
  const columns: DrillColumn<Record<string, unknown>>[] = ordered.map((k) => ({
    label: humanize(k),
    align: typeof first[k] === 'number' ? 'right' : 'left',
    value: (r) => {
      const v = r[k];
      if (typeof v !== 'number') return String(v ?? '');
      return fmt && k !== x ? fmt(v) : v.toLocaleString('en-IN');
    },
    text: (r) => String(r[k] ?? ''),
  }));
  return { title, subtitle: 'The figures behind this chart', rows: data as Record<string, unknown>[], columns };
}

/** Wraps a KPI card so clicking it opens `drill` (keyboard: Enter / Space). */
function Clickable({ drill, title, children }: { drill?: AnyDrill | null; title: string; children: ReactNode }) {
  const open = useOpenDrill();
  if (!drill) return <>{children}</>;
  const go = () => open({ ...drill, title: drill.title || title });
  return (
    <div
      role="button"
      tabIndex={0}
      title={`Show ${title} details`}
      className="h-full cursor-pointer rounded-2xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--primary)]"
      onClick={go}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          go();
        }
      }}
    >
      {children}
    </div>
  );
}

function useScopedId(title: string) {
  const scope = useContext(ScopeContext);
  return `${scope}:${title}`;
}

/** "Hidden: [Card +] [Chart +] · Show all" — renders nothing when nothing is hidden. */
function HiddenTray({ scope }: { scope: string }) {
  const { hidden, show, showAll } = useHiddenPanels();
  const mine = hidden.filter((e) => e.id.startsWith(`${scope}:`));
  if (!mine.length) return null;
  return (
    <div
      data-export-skip
      className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-dashed px-3 py-2 text-xs"
      style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}
    >
      <EyeOff size={13} aria-hidden="true" />
      <span className="font-semibold">Hidden</span>
      {mine.map((e) => (
        <button
          key={e.id}
          type="button"
          onClick={() => show(e.id)}
          className="flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 font-medium transition hover:bg-[var(--bg-hover)]"
          style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}
          title={`Show ${e.title}`}
        >
          {e.title}
          <Plus size={12} aria-hidden="true" />
        </button>
      ))}
      {mine.length > 1 && (
        <button type="button" onClick={() => showAll(`${scope}:`)} className="ml-1 cursor-pointer font-semibold hover:underline" style={{ color: 'var(--primary)' }}>
          Show all
        </button>
      )}
    </div>
  );
}

function MinusButton({ title, onClick, className = '' }: { title: string; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      data-export-skip
      aria-label={`Hide ${title}`}
      title={`Hide ${title}`}
      className={`grid h-6 w-6 shrink-0 cursor-pointer place-items-center rounded-full border transition hover:bg-[var(--bg-hover)] ${className}`}
      style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)' }}
    >
      <Minus size={13} aria-hidden="true" />
    </button>
  );
}

/**
 * Any card: a "−" sits on its top-right corner (fully visible on hover or
 * keyboard focus); hidden, the card is removed and listed in the tray.
 */
export function Hideable({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  const id = useScopedId(title);
  const { isHidden, hide } = useHiddenPanels();
  if (isHidden(id)) return null;
  return (
    <div className={`group relative min-w-0 [&>*:first-child]:h-full ${className}`}>
      {children}
      <MinusButton
        title={title}
        onClick={() => hide(id, title)}
        className="absolute -right-2 -top-2 z-10 opacity-0 shadow-sm transition-opacity group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-60"
      />
    </div>
  );
}

/** ReportChartCard with the "−" in its header action slot. */
export function HideableChartCard({ action, drill, ...props }: ComponentProps<typeof ReportChartCard> & { drill?: AnyDrill | null }) {
  const id = useScopedId(props.title);
  const { isHidden, hide } = useHiddenPanels();
  const open = useOpenDrill();
  if (isHidden(id)) return null;
  // An explicit drill first, else the chart's own dataset.
  const table = drill ?? chartTable(props.title, props.children);
  // Clicking anywhere on the chart opens its figures, like the Admin Overview.
  const body = table ? (
    <div
      role="button"
      tabIndex={0}
      title="Click to see the data behind this chart"
      className="h-full w-full cursor-pointer rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--primary)]"
      onClick={() => open(table)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          open(table);
        }
      }}
    >
      {props.children}
    </div>
  ) : (
    props.children
  );
  return (
    <ReportChartCard
      {...props}
      height={props.height ?? 300}
      className={`${props.className ?? ''} rounded-2xl transition-shadow duration-200 hover:shadow-[0_12px_32px_-14px_rgba(15,23,42,0.28)]`}
      action={
        <span className="flex items-center gap-2">
          {action}
          {table && (
            <button
              type="button"
              onClick={() => open(table)}
              data-export-skip
              aria-label={`View data for ${props.title}`}
              title="View data"
              className="grid h-6 w-6 shrink-0 cursor-pointer place-items-center rounded-full border transition hover:bg-[var(--bg-hover)]"
              style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)' }}
            >
              <Table2 size={13} aria-hidden="true" />
            </button>
          )}
          <MinusButton title={props.title} onClick={() => hide(id, props.title)} />
        </span>
      }
    >
      {body}
    </ReportChartCard>
  );
}

/** A labelled band between groups of cards on a one-page dashboard. */
export function DashSection({ title, hint, icon: Icon, children }: { title: string; hint?: string; icon?: React.ComponentType<{ size?: number }>; children: ReactNode }) {
  return (
    <section className="space-y-4">
      <div className="flex items-center gap-3">
        {Icon && (
          <span className="grid h-8 w-8 place-items-center rounded-xl" style={{ backgroundColor: 'color-mix(in srgb, var(--primary) 12%, transparent)', color: 'var(--primary)' }}>
            <Icon size={16} />
          </span>
        )}
        <div className="min-w-0">
          <h2 className="text-[15px] font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>{title}</h2>
          {hint && <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{hint}</p>}
        </div>
        <span aria-hidden="true" className="ml-2 h-px flex-1" style={{ backgroundColor: 'var(--border-main)' }} />
      </div>
      {children}
    </section>
  );
}

/** KPICard with a "−" on its corner. */
export function HideableKpiCard({ drill, ...props }: ComponentProps<typeof KPICard> & { drill?: AnyDrill | null }) {
  return (
    <Hideable title={props.label}>
      <Clickable drill={drill} title={props.label}>
        <KPICard {...props} />
      </Clickable>
    </Hideable>
  );
}

/** ModuleKpiRow whose cards each carry a "−"; hidden cards drop out of the row. */
export function HideableKpiRow({ items, drill, ...props }: ComponentProps<typeof ModuleKpiRow> & {
  /** Records behind the cards; each card opens them titled with its own label. */
  drill?: AnyDrill | null | ((item: ModuleKpiItem) => AnyDrill | null);
}) {
  const scope = useContext(ScopeContext);
  const { isHidden } = useHiddenPanels();
  const visible = items.filter((i: ModuleKpiItem) => !isHidden(`${scope}:${i.label}`));
  if (!visible.length) return null;
  return (
    <ModuleKpiRow
      {...props}
      items={visible}
      wrapItem={(item, card) => {
        const d = typeof drill === 'function' ? drill(item) : drill;
        return (
          <Hideable key={item.id} title={item.label}>
            <Clickable drill={d ? { ...d, title: `${item.label} · ${item.value}` } : null} title={item.label}>
              {card}
            </Clickable>
          </Hideable>
        );
      }}
    />
  );
}
