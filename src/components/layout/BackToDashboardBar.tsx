'use client';

/**
 * "← Back to <dashboard>" strip on any page opened from a dashboard
 * drill-down. Those links carry ?back=<dashboard path + query>; only an
 * in-app path is honoured, so the parameter can't send anyone off-site.
 */

import { Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';

const LABELS: Array<[RegExp, string]> = [
  [/^\/dashboard\/hr(\?|$)/, 'HR Overview'],
  [/^\/dashboard\/payroll(\?|$)/, 'Payroll Overview'],
  [/^\/(\?|$)/, 'Admin Overview'],
];

function Bar() {
  const back = useSearchParams().get('back');
  if (!back || !back.startsWith('/') || back.startsWith('//')) return null;
  const label = LABELS.find(([re]) => re.test(back))?.[1] ?? 'Dashboard';
  return (
    <div className="mb-3">
      <Link
        href={back}
        className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition hover:bg-[var(--bg-hover)]"
        style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)', backgroundColor: 'var(--bg-card)' }}
      >
        <ArrowLeft size={13} aria-hidden="true" />
        Back to {label}
      </Link>
    </div>
  );
}

export function BackToDashboardBar() {
  return (
    <Suspense fallback={null}>
      <Bar />
    </Suspense>
  );
}

/** Adds ?back=<current page> to a link leaving a dashboard. */
export function withBack(href: string): string {
  if (typeof window === 'undefined') return href;
  const here = window.location.pathname + window.location.search;
  return `${href}${href.includes('?') ? '&' : '?'}back=${encodeURIComponent(here)}`;
}
