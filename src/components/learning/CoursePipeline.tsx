/**
 * The course builder's stage pipeline: New course → Add lessons → Upload
 * questions → Publish → Assign. Each stage is a card that shows done / now /
 * to do (or a warning when something is missing) with one action button, so
 * HR always sees what is left before employees can start.
 */

'use client';

import { AlertTriangle, Check, Lock } from 'lucide-react';
import { Button } from '@/components/ui';
import './learning.css';

export type StageState = 'done' | 'current' | 'todo' | 'warn';
export interface Stage { key: string; label: string; state: StageState; hint: string; actionLabel?: string; onAction?: () => void; disabled?: boolean }

/** Card wash, card border, step circle and label colour per state — tokens only, so every theme and dark mode follow. */
const LOOK: Record<StageState, { card: string; border: string; dot: string; dotFg: string; label: string }> = {
  done: { card: 'var(--color-success-bg)', border: 'color-mix(in srgb, var(--color-success) 35%, var(--border-main))', dot: 'var(--color-success)', dotFg: 'var(--primary-foreground)', label: 'var(--color-success-text)' },
  current: { card: 'var(--primary-light)', border: 'var(--primary)', dot: 'var(--primary)', dotFg: 'var(--primary-foreground)', label: 'var(--primary)' },
  warn: { card: 'var(--color-warning-bg)', border: 'color-mix(in srgb, var(--color-warning) 55%, var(--border-main))', dot: 'var(--color-warning)', dotFg: 'var(--primary-foreground)', label: 'var(--color-warning-text)' },
  todo: { card: 'var(--bg-subtle)', border: 'var(--border-main)', dot: 'var(--bg-card)', dotFg: 'var(--text-muted)', label: 'var(--text-muted)' },
};

export default function CoursePipeline({ stages }: { stages: Stage[] }) {
  return (
    <nav aria-label="Course setup steps" className="card p-3 sm:p-4">
      <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {stages.map((s, i) => {
          const look = LOOK[s.state];
          const locked = s.state === 'todo' && s.disabled;
          return (
            <li
              key={s.key}
              aria-current={s.state === 'current' ? 'step' : undefined}
              className={`flex min-w-0 items-start gap-3 rounded-xl p-3 ${s.state === 'current' ? 'border-2' : 'border'}`}
              style={{ backgroundColor: look.card, borderColor: look.border }}
            >
              <span
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold"
                style={{ backgroundColor: look.dot, color: look.dotFg, border: s.state === 'todo' ? '1px solid var(--border-main)' : undefined }}
              >
                {s.state === 'done' ? <Check className="h-4 w-4" aria-hidden /> : locked ? <Lock className="h-4 w-4" aria-hidden /> : i + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1 text-sm font-semibold leading-tight" style={{ color: look.label }}>
                  {i + 1}. {s.label}
                  {locked && <Lock className="h-3 w-3" aria-hidden />}
                </span>
                {s.state === 'current' || s.state === 'warn' ? (
                  <span
                    className="mt-1 inline-flex max-w-full items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold"
                    style={{
                      backgroundColor: s.state === 'warn' ? 'color-mix(in srgb, var(--color-warning) 16%, var(--bg-card))' : 'color-mix(in srgb, var(--primary) 12%, var(--bg-card))',
                      color: s.state === 'warn' ? 'var(--color-warning-text)' : 'var(--primary)',
                    }}
                  >
                    {s.state === 'warn' && <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden />}
                    <span className="truncate">{s.hint}</span>
                  </span>
                ) : (
                  <span className="mt-0.5 block text-xs" style={{ color: s.state === 'done' ? 'var(--color-success-text)' : 'var(--text-muted)' }}>{s.hint}</span>
                )}
                {s.actionLabel && s.onAction && (
                  <Button
                    size="xs"
                    variant={s.state === 'current' || s.state === 'warn' ? 'primary' : 'secondary'}
                    className="mt-2 rounded-lg"
                    disabled={s.disabled}
                    onClick={s.onAction}
                  >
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
