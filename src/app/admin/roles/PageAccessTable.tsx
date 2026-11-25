/**
 * One module's pages, grouped by submodule, with View and Edit for each page.
 * The boxes in a submodule row set the whole submodule.
 */

'use client';

import { Checkbox } from '@/components/ui';
import type { PageAccess, PageGroup, PageLevel } from '@/lib/pageAccess/catalog';

interface Props {
  groups: PageGroup[];
  levels: PageAccess;
  disabled: boolean;
  accent: string;
  onChange: (paths: string[], level: PageLevel) => void;
}

const COLS = 'grid grid-cols-[minmax(0,1fr)_64px_64px] items-center gap-2 px-3';

export function PageAccessTable({ groups, levels, disabled, accent, onChange }: Props) {
  const at = (path: string) => levels[path] ?? 'NONE';
  return (
    <div className="overflow-hidden rounded-lg border" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
      <div
        className={`${COLS} border-b py-2 text-[11px] font-semibold uppercase tracking-wider`}
        style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
      >
        <span>Submodule / Page</span>
        <span className="text-center">View</span>
        <span className="text-center">Edit</span>
      </div>
      {groups.map((g) => {
        const paths = g.pages.map((p) => p.path);
        const viewed = paths.filter((p) => at(p) !== 'NONE').length;
        const edited = paths.filter((p) => at(p) === 'EDIT').length;
        return (
          <div key={g.label}>
            <div
              className={`${COLS} border-b py-1.5`}
              style={{ borderColor: 'var(--border-main)', backgroundColor: `color-mix(in srgb, ${accent} 6%, transparent)` }}
            >
              <span className="truncate text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                {g.label}
                <span className="ml-2 font-normal tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  {viewed} of {paths.length} open
                </span>
              </span>
              <span className="flex justify-center">
                <Checkbox
                  aria-label={`View every page in ${g.label}`}
                  checked={viewed === paths.length}
                  indeterminate={viewed > 0}
                  disabled={disabled}
                  onChange={(on) => onChange(on ? paths.filter((p) => at(p) === 'NONE') : paths, on ? 'VIEW' : 'NONE')}
                />
              </span>
              <span className="flex justify-center">
                <Checkbox
                  aria-label={`Edit every page in ${g.label}`}
                  checked={edited === paths.length}
                  indeterminate={edited > 0}
                  disabled={disabled}
                  onChange={(on) => onChange(on ? paths : paths.filter((p) => at(p) === 'EDIT'), on ? 'EDIT' : 'VIEW')}
                />
              </span>
            </div>
            {g.pages.map((p) => {
              const level = at(p.path);
              return (
                <div key={p.path} className={`${COLS} border-b py-1.5 last:border-b-0 hover:bg-[var(--bg-hover)]`} style={{ borderColor: 'var(--border-main)' }}>
                  <span className="min-w-0 pl-3">
                    <span className="block truncate text-xs" style={{ color: level === 'NONE' ? 'var(--text-muted)' : 'var(--text-primary)' }}>
                      {p.label}
                      {p.parent && p.parent !== p.label && <span style={{ color: 'var(--text-muted)' }}> · {p.parent}</span>}
                    </span>
                    <span className="block truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>{p.path}</span>
                  </span>
                  <span className="flex justify-center">
                    <Checkbox
                      aria-label={`View ${p.label}`}
                      checked={level !== 'NONE'}
                      disabled={disabled}
                      onChange={(on) => onChange([p.path], on ? 'VIEW' : 'NONE')}
                    />
                  </span>
                  <span className="flex justify-center">
                    <Checkbox
                      aria-label={`Edit ${p.label}`}
                      checked={level === 'EDIT'}
                      disabled={disabled}
                      onChange={(on) => onChange([p.path], on ? 'EDIT' : 'VIEW')}
                    />
                  </span>
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
