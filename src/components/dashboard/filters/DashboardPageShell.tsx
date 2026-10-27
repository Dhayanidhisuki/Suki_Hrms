'use client';

import { Suspense, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { Maximize2 } from 'lucide-react';
import { PageHeader, Spinner } from '@/components/ui';
import { OverlayModal } from '@/components/ui/OverlayModal';
import { HideScope } from '@/components/dashboard/hide/Hideable';
import { DashboardFilterBar } from './DashboardFilterBar';
import { DashboardExport } from './DashboardExport';
import { useDashboardFilters, type DashboardFilters } from './useDashboardFilters';

export interface DashboardSectionProps {
  filters: DashboardFilters;
}

/** A full former child page, opened from the one-page overview in a dialog. */
export interface DashboardDetail {
  key: string;
  label: string;
  description: string;
  Component: ComponentType<DashboardSectionProps>;
}

interface Props {
  title: string;
  description: string;
  /** File name stem for exports, e.g. "hr-overview". */
  exportName: string;
  /** The page body, given the current filters and a way to open a detail. */
  children: (filters: DashboardFilters, openDetail: (key: string) => void) => ReactNode;
  details: DashboardDetail[];
}

function ShellInner({ title, description, exportName, children, details }: Props) {
  const { filters, setFilter, setRange, reset, params, setParams } = useDashboardFilters();
  const exportRef = useRef<HTMLDivElement>(null);
  // ?section=<key> (old child-page URLs, Admin Overview's "Full view") opens that detail.
  const openKey = params.get('section');
  // Opening pushes a history entry, so the browser's Back button closes the dialog.
  // Closing steps back only over an entry this page pushed — a dialog opened
  // straight from a link just drops ?section instead of leaving the page.
  const [pushed, setPushed] = useState(false);
  const setOpenKey = (key: string | null) => {
    if (key) {
      setPushed(true);
      setParams({ section: key }, { push: true });
    } else if (pushed) {
      setPushed(false);
      window.history.back();
    } else {
      setParams({ section: null });
    }
  };
  const open = details.find((d) => d.key === openKey) ?? null;

  return (
    <div ref={exportRef} className="space-y-4">
      <PageHeader eyebrow="Dashboard" title={title} description={description} />
      <DashboardFilterBar
        filters={filters}
        setFilter={setFilter}
        setRange={setRange}
        reset={reset}
        actions={<DashboardExport targetRef={exportRef} fileName={exportName} />}
      />
      <HideScope scope={title}>{children(filters, setOpenKey)}</HideScope>

      {details.length > 0 && (
        <section aria-label="Full details" className="rounded-2xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }} data-export-skip>
          <p className="mb-3 text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            Full details
          </p>
          <div className="flex flex-wrap gap-2">
            {details.map((d) => (
              <button
                key={d.key}
                type="button"
                onClick={() => setOpenKey(d.key)}
                title={d.description}
                className="flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition hover:bg-[var(--bg-hover)]"
                style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}
              >
                <Maximize2 size={12} aria-hidden="true" />
                {d.label}
              </button>
            ))}
          </div>
        </section>
      )}

      <OverlayModal open={open != null} onClose={() => setOpenKey(null)} title={open?.label ?? ''} subtitle={open?.description} size="5xl">
        {open && (
          <HideScope scope={`${title}.${open.key}`}>
            <open.Component filters={filters} />
          </HideScope>
        )}
      </OverlayModal>
    </div>
  );
}

/**
 * A one-page Dashboard: header with Export, the global filter bar, the
 * page's essentials, and "Full details" buttons that open each former child
 * page (as a section) in a large dialog — so nothing the old pages showed is
 * lost. Must stay inside Suspense (the filters read the URL).
 */
export function DashboardPageShell(props: Props) {
  return (
    <Suspense fallback={<div className="flex min-h-[40vh] items-center justify-center"><Spinner /></div>}>
      <ShellInner {...props} />
    </Suspense>
  );
}
