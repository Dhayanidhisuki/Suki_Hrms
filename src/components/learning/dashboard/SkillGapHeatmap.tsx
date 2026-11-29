'use client';

import { useState } from 'react';
import type { Heatmap } from './derive';
import { CardLink, DashCard, EmptyLine, SkeletonBlock } from './parts';

const TOP = 8;

/**
 * Cell colour by open-gap count. The scale runs 0 → 4+ like the design, and
 * stretches to the busiest cell when a plant has more gaps than that.
 */
function heat(n: number, scale: number): { bg: string; fg: string } {
  if (n <= 0) return { bg: 'var(--color-success-bg)', fg: 'var(--color-success-text)' };
  const t = n / scale;
  if (t <= 0.25) return { bg: 'var(--color-warning-bg)', fg: 'var(--color-warning-text)' };
  if (t <= 0.5) return { bg: 'color-mix(in srgb, var(--color-warning) 35%, var(--bg-card))', fg: 'var(--color-warning-text)' };
  if (t <= 0.75) return { bg: 'var(--color-warning)', fg: 'var(--primary-foreground)' };
  return { bg: 'var(--color-danger)', fg: 'var(--primary-foreground)' };
}

/** Departments × skill categories, each cell the number of open skill gaps. */
export default function SkillGapHeatmap({ map, loading }: { map: Heatmap | null; loading: boolean }) {
  const [all, setAll] = useState(false);
  const scale = Math.max(4, map?.max ?? 0);
  const legend = [0, scale * 0.25, scale * 0.5, scale * 0.75, scale];
  const departments = map ? (all ? map.departments : map.departments.slice(0, TOP)) : [];

  return (
    <DashCard
      title="Skill gaps by department"
      subtitle="Open gaps (people below the required level) per skill category"
      actions={(
        <div className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11px]" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}>
          <span>0</span>
          <span className="flex gap-0.5" aria-hidden>
            {legend.map((v, i) => <span key={i} className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: heat(v, scale).bg }} />)}
          </span>
          <span style={{ color: 'var(--color-danger-text)' }}>{Math.round(scale)}+</span>
        </div>
      )}
      footer={map && map.departments.length > 0 ? (
        <>
          <span>{map.totalGaps.toLocaleString('en-IN')} open gaps across {map.departments.length} {map.departments.length === 1 ? 'department' : 'departments'}</span>
          <span className="flex items-center gap-3">
            {map.departments.length > TOP && (
              <button type="button" onClick={() => setAll((v) => !v)} className="cursor-pointer text-xs font-semibold hover:underline" style={{ color: 'var(--primary)' }}>
                {all ? `Show top ${TOP}` : `Show all ${map.departments.length}`}
              </button>
            )}
            <CardLink href="/learning/skill-grid">Open skill matrix</CardLink>
          </span>
        </>
      ) : undefined}
    >
      {loading && !map ? (
        <SkeletonBlock className="h-56" />
      ) : !map ? (
        <EmptyLine>The skill matrix is not available right now.</EmptyLine>
      ) : map.departments.length === 0 ? (
        <EmptyLine>No skill requirements set for any department yet — set them in Masters → Learning.</EmptyLine>
      ) : (
        <div className="-mx-1 overflow-x-auto px-1">
          <table className="w-full border-separate text-sm" style={{ borderSpacing: 0 }}>
            <thead>
              <tr>
                <th scope="col" className="whitespace-nowrap pb-2 pr-3 text-left text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Department</th>
                {map.categories.map((c) => (
                  <th key={c.name} scope="col" className="whitespace-nowrap px-1.5 pb-2 text-center text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>{c.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {departments.map((d) => (
                <tr key={d.name}>
                  <th scope="row" className="border-t py-2 pr-3 text-left text-[13px] font-medium" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
                    <span className="block max-w-[12rem] truncate" title={`${d.name}: ${d.total} open ${d.total === 1 ? 'gap' : 'gaps'}`}>{d.name}</span>
                  </th>
                  {map.categories.map((c) => {
                    const n = map.cell(d.name, c.name);
                    const tone = n == null ? null : heat(n, scale);
                    return (
                      <td key={c.name} className="border-t px-1.5 py-2 text-center" style={{ borderColor: 'var(--border-main)' }}>
                        {tone ? (
                          <span
                            title={`${d.name} · ${c.name}: ${n} open ${n === 1 ? 'gap' : 'gaps'}`}
                            className="inline-flex h-7 min-w-10 items-center justify-center rounded-md px-1.5 text-xs font-bold tabular-nums"
                            style={{ backgroundColor: tone.bg, color: tone.fg }}
                          >
                            {n}
                          </span>
                        ) : (
                          <span title={`No ${c.name} skills required in ${d.name}`} className="text-xs" style={{ color: 'var(--text-subtle)' }}>–</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </DashCard>
  );
}
