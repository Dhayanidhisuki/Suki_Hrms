'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { DesignationLevels } from '@/lib/learning/dashboardExtras';
import { DashCard, EmptyLine } from './parts';

/** Levels are ordered, so they share one ramp of the theme colour (light → full); works in dark mode too. */
const SEGMENTS: { key: keyof Pick<DesignationLevels, 'l1' | 'l2' | 'l3' | 'l4' | 'notRated'>; label: string; color: string }[] = [
  { key: 'l1', label: 'L1', color: 'color-mix(in srgb, var(--primary) 28%, var(--bg-card))' },
  { key: 'l2', label: 'L2', color: 'color-mix(in srgb, var(--primary) 52%, var(--bg-card))' },
  { key: 'l3', label: 'L3', color: 'color-mix(in srgb, var(--primary) 76%, var(--bg-card))' },
  { key: 'l4', label: 'L4+', color: 'var(--primary)' },
  { key: 'notRated', label: 'Not rated', color: 'var(--border-strong)' },
];

const TOP = 8;

/** 100% stacked bar per designation of its people's current skill levels. */
export default function DesignationSkillLevels({ rows }: { rows: DesignationLevels[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, TOP);
  return (
    <DashCard
      title="Skill levels by designation"
      subtitle="Current level on each skill the job needs"
      actions={rows.length > TOP ? (
        <button type="button" onClick={() => setAll((v) => !v)} className="cursor-pointer text-xs font-semibold hover:underline" style={{ color: 'var(--primary)' }}>
          {all ? 'Show top 8' : `Show all ${rows.length}`}
        </button>
      ) : undefined}
    >
      {rows.length === 0 ? (
        <EmptyLine>No skill levels set for any designation yet — set them in Masters → Learning → Competencies &amp; Role Requirements.</EmptyLine>
      ) : (
        <>
          <ul className="space-y-2.5">
            {shown.map((d) => (
              <li key={d.designation}>
                <Link
                  href="/learning/skill-grid"
                  className="group grid grid-cols-[minmax(0,8rem)_1fr_auto] items-center gap-3 rounded-lg px-1 py-0.5 sm:grid-cols-[minmax(0,10rem)_1fr_auto]"
                  title={`${d.designation}: ${SEGMENTS.map((s) => `${s.label} ${d[s.key]}`).join(', ')} — open the skill grid`}
                >
                  <span className="truncate text-xs font-medium group-hover:underline" style={{ color: 'var(--text-primary)' }}>{d.designation}</span>
                  <span className="flex h-3 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                    {SEGMENTS.map((s) => (d[s.key] > 0 ? (
                      <span key={s.key} style={{ width: `${(d[s.key] / d.pairs) * 100}%`, backgroundColor: s.color }} />
                    ) : null))}
                  </span>
                  <span className="whitespace-nowrap text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>{d.people} {d.people === 1 ? 'person' : 'people'}</span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1">
            {SEGMENTS.map((s) => (
              <span key={s.key} className="inline-flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />{s.label}
              </span>
            ))}
          </div>
        </>
      )}
    </DashCard>
  );
}
