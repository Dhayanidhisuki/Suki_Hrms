/**
 * The one thing to do next for a candidate: a button for whoever can do it, and
 * for everyone else a plain note saying who it is waiting on.
 */

'use client';

import Link from 'next/link';
import { ArrowRight, CheckCircle2, Clock } from 'lucide-react';
import type { CandidateFlow } from '@/lib/recruitment/flow';

export default function NextActionCell({ flow, size = 'sm' }: { flow: CandidateFlow | null | undefined; size?: 'sm' | 'md' }) {
  if (!flow) return null;
  if (flow.done) {
    return (
      <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium" style={{ color: 'var(--color-success)' }}>
        <CheckCircle2 size={14} /> Employee created
      </span>
    );
  }
  if (!flow.action) {
    return <span className="whitespace-nowrap text-xs" style={{ color: 'var(--text-muted)' }}>{flow.closed ? 'Closed' : 'No next step'}</span>;
  }
  if (flow.canAct) {
    return (
      <Link
        href={flow.action.href}
        onClick={(e) => e.stopPropagation()}
        className={`inline-flex items-center gap-1 whitespace-nowrap rounded-lg font-semibold text-white transition hover:opacity-90 ${size === 'md' ? 'px-3.5 py-2 text-sm' : 'px-2.5 py-1 text-xs'}`}
        style={{ backgroundColor: 'var(--primary)' }}
      >
        {flow.action.label}
        <ArrowRight size={size === 'md' ? 14 : 12} />
      </Link>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs" style={{ color: 'var(--text-muted)' }}>
      <Clock size={13} className="shrink-0" />
      {flow.waitingOn ?? `Next: ${flow.action.label}`}
    </span>
  );
}
