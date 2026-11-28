/**
 * The course builder's stage pipeline: New course → Add lessons → Upload
 * questions → Publish → Assign. Each stage shows done / now / to do (or a
 * warning when something is missing) with one action button, so HR always
 * sees what is left before employees can start.
 */

'use client';

import { AlertTriangle, Check } from 'lucide-react';
import { Button } from '@/components/ui';
import './learning.css';

export type StageState = 'done' | 'current' | 'todo' | 'warn';
export interface Stage { key: string; label: string; state: StageState; hint: string; actionLabel?: string; onAction?: () => void; disabled?: boolean }

const RING: Record<StageState, { bg: string; fg: string; border: string }> = {
  done: { bg: 'var(--color-success)', fg: '#fff', border: 'var(--color-success)' },
  current: { bg: 'var(--primary)', fg: '#fff', border: 'var(--primary)' },
  warn: { bg: 'color-mix(in srgb, var(--color-warning) 18%, var(--bg-card))', fg: 'var(--color-warning)', border: 'var(--color-warning)' },
  todo: { bg: 'var(--bg-card)', fg: 'var(--text-muted)', border: 'var(--border-main)' },
};

export default function CoursePipeline({ stages }: { stages: Stage[] }) {
  return (
    <nav aria-label="Course setup steps" className="rounded-3xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
      <ol className="grid gap-4 md:grid-cols-5 md:gap-2">
        {stages.map((s, i) => {
          const r = RING[s.state];
          return (
            <li key={s.key} className="relative flex gap-3 md:flex-col md:items-center md:text-center" aria-current={s.state === 'current' ? 'step' : undefined}>
              {/* connector to the next stage (desktop: horizontal) */}
              {i < stages.length - 1 && (
                <span className="absolute left-[calc(50%+22px)] right-[calc(-50%+22px)] top-[18px] hidden h-[3px] rounded md:block" aria-hidden
                  style={{ backgroundColor: s.state === 'done' ? 'var(--color-success)' : 'var(--border-main)' }} />
              )}
              <span className="relative z-[1] flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-[3px] text-sm font-bold"
                style={{ backgroundColor: r.bg, color: r.fg, borderColor: r.border }}>
                {s.state === 'done' ? <Check className="h-4 w-4" aria-hidden /> : s.state === 'warn' ? <AlertTriangle className="h-4 w-4" aria-hidden /> : i + 1}
              </span>
              <span className="min-w-0 flex-1 md:flex-none">
                <span className="block text-sm font-semibold">{s.label}</span>
                <span className="block text-xs" style={{ color: s.state === 'warn' ? 'var(--color-warning)' : 'var(--text-muted)' }}>{s.hint}</span>
                {s.actionLabel && s.onAction && (
                  <Button size="xs" variant={s.state === 'current' || s.state === 'warn' ? 'primary' : 'secondary'} className="mt-2 rounded-lg" disabled={s.disabled} onClick={s.onAction}>
                    {s.actionLabel}
                  </Button>
                )}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
