/**
 * The four summary cards on the learning home: My courses, My skills, Best test
 * score, Learning streak. Small label, big number, a small visual, one caption.
 */

'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { BookOpen, Flame, Sparkles, Trophy } from 'lucide-react';
import { SKILL_TONE, fmtSeconds, type Home } from './HomeParts';

function Summary({ label, icon, value, visual, caption, href, index }: { label: string; icon: ReactNode; value: ReactNode; visual?: ReactNode; caption: ReactNode; href?: string; index: number }) {
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>{label}</span>
        <span aria-hidden style={{ color: 'var(--text-muted)' }}>{icon}</span>
      </div>
      <div className="mt-1 text-[26px] font-semibold leading-tight tabular-nums" style={{ color: 'var(--text-primary)' }}>{value}</div>
      {visual && <div className="mt-2">{visual}</div>}
      <div className="mt-2 text-xs" style={{ color: 'var(--text-muted)' }}>{caption}</div>
    </>
  );
  const cls = 'learn-stagger block h-full rounded-2xl border p-4';
  const style = { borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', ['--sibling-index' as string]: index + 1 };
  return href
    ? <Link href={href} className={`${cls} transition-colors hover:border-[var(--border-strong)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]`} style={style}>{body}</Link>
    : <div className={cls} style={style}>{body}</div>;
}

export default function SummaryCards({ data }: { data: Home }) {
  const c = data.cards;
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Summary index={0} label="My courses" icon={<BookOpen className="h-4 w-4" />} value={c.activeCourses} href="/ess/my-courses"
        visual={
          <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}
            role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={c.activeAvgPct} aria-label="Average progress of your active courses">
            <div className="h-full rounded-full" style={{ width: `${c.activeAvgPct}%`, backgroundColor: 'var(--primary)' }} />
          </div>
        }
        caption={c.activeCourses ? `${c.activeAvgPct}% done` : 'No active courses'} />

      <Summary index={1} label="My skills" icon={<Sparkles className="h-4 w-4" />} href="/ess/my-skills"
        value={c.skillsTotal ? <>{c.skillsTotal - c.skillGaps} <span className="text-sm font-medium" style={{ color: 'var(--text-muted)' }}>of {c.skillsTotal} met</span></> : '—'}
        visual={c.skillDots.length > 0 ? (
          <ul className="flex flex-wrap gap-1.5" aria-label="Your level / level your job needs">
            {c.skillDots.map((s) => {
              const t = SKILL_TONE[s.tone];
              return (
                <li key={s.skillId} title={`${s.name}: ${s.have ?? 'not rated'} / ${s.need} — ${t.label}`}
                  aria-label={`${s.name}: level ${s.have ?? 'not rated'} of ${s.need} needed, ${t.label}`}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums"
                  style={{ backgroundColor: t.bg, color: t.fg }}>
                  {s.have ?? '–'}/{s.need}
                </li>
              );
            })}
          </ul>
        ) : undefined}
        caption={!c.skillsTotal ? 'No skills set for your job yet' : c.skillGaps ? `${c.skillGaps} gap${c.skillGaps === 1 ? '' : 's'} to close` : 'All at job level'} />

      <Summary index={2} label="Best test score" icon={<Trophy className="h-4 w-4" />}
        value={c.bestScorePct == null ? '—' : `${c.bestScorePct}%`}
        caption={c.bestScorePct == null ? 'No tests yet this month' : 'Best this month'} />

      <Summary index={3} label="Learning streak" icon={<Flame className="h-4 w-4" />}
        value={<>{data.streakDays} <span className="text-sm font-medium" style={{ color: 'var(--text-muted)' }}>day{data.streakDays === 1 ? '' : 's'}</span></>}
        visual={
          <div className="flex gap-1" aria-hidden>
            {Array.from({ length: 7 }, (_, i) => (
              <span key={i} className="h-1.5 flex-1 rounded-full"
                style={{ backgroundColor: i < Math.min(7, data.streakDays) ? 'var(--color-warning)' : 'var(--bg-subtle)' }} />
            ))}
          </div>
        }
        caption={`${fmtSeconds(c.secondsThisWeek)} this week`} />
    </div>
  );
}
