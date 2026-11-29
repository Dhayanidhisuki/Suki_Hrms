/**
 * One module's pages, grouped by submodule, with View and Edit for each page.
 * The boxes in a submodule row set the whole submodule. Employee Master also
 * opens into the tabs of an employee's profile (View only = Read only, neither
 * = Hidden); a tab is never more open than Employee Master itself.
 */

'use client';

import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Checkbox } from '@/components/ui';
import { EMPLOYEE_MASTER_PATH, EMPLOYEE_TABS, employeeMasterLevel, employeeTabAccessKey, employeeTabLevel } from '@/lib/pageAccess/employeeTabs';
import type { PageAccess, PageGroup, PageLevel } from '@/lib/pageAccess/catalog';

interface Props {
  groups: PageGroup[];
  levels: PageAccess;
  disabled: boolean;
  accent: string;
  onChange: (paths: string[], level: PageLevel) => void;
  /** Employee profile tabs: keys from employeeTabAccessKey. */
  onTabChange?: (keys: string[], level: PageLevel) => void;
}

const COLS = 'grid grid-cols-[minmax(0,1fr)_64px_64px] items-center gap-2 px-3';

export function PageAccessTable({ groups, levels, disabled, accent, onChange, onTabChange }: Props) {
  const at = (path: string) => levels[path] ?? 'NONE';
  const [tabsOpen, setTabsOpen] = useState(false);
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
              const hasTabs = p.path === EMPLOYEE_MASTER_PATH && !!onTabChange;
              return (
                <div key={p.path}>
                <div className={`${COLS} border-b py-1.5 hover:bg-[var(--bg-hover)]`} style={{ borderColor: 'var(--border-main)' }}>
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
                {hasTabs && onTabChange && (
                  <EmployeeTabRows levels={levels} disabled={disabled} open={tabsOpen} onToggle={() => setTabsOpen((v) => !v)} onChange={onTabChange} />
                )}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

const TAG = 'rounded-full px-1.5 py-px text-[10px] font-medium';

/** The tabs of an employee's profile, folded under the Employee Master row. */
function EmployeeTabRows({
  levels,
  disabled,
  open,
  onToggle,
  onChange,
}: {
  levels: PageAccess;
  disabled: boolean;
  open: boolean;
  onToggle: () => void;
  onChange: (keys: string[], level: PageLevel) => void;
}) {
  const page = employeeMasterLevel(levels);
  const tabLevel = (key: string) => employeeTabLevel(key, levels);
  const hidden = EMPLOYEE_TABS.filter((t) => tabLevel(t.key) === 'NONE').length;
  const readOnly = EMPLOYEE_TABS.filter((t) => tabLevel(t.key) === 'VIEW').length;
  const summary = [hidden ? `${hidden} hidden` : '', readOnly ? `${readOnly} read only` : ''].filter(Boolean).join(' · ') || 'all as Employee Master';
  return (
    <div className="border-b" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex w-full items-center gap-1.5 px-3 py-1.5 pl-6 text-left text-[11px] font-medium hover:bg-[var(--bg-hover)]"
        style={{ color: 'var(--text-secondary)' }}
      >
        {open ? <ChevronDown size={13} aria-hidden /> : <ChevronRight size={13} aria-hidden />}
        Employee profile tabs ({EMPLOYEE_TABS.length})
        <span className="font-normal" style={{ color: 'var(--text-muted)' }}>— {summary}</span>
      </button>
      {open && (
        <>
          <p className="px-3 pb-1.5 pl-10 text-[10px]" style={{ color: 'var(--text-muted)' }}>
            View only = Read only. Neither ticked = Hidden (the tab and its data are not shown). Read only also stops Bulk Upload from changing that tab&apos;s data.
          </p>
          {EMPLOYEE_TABS.map((t) => {
            const key = employeeTabAccessKey(t.key);
            const level = tabLevel(t.key);
            return (
              <div key={t.key} className={`${COLS} border-t py-1 hover:bg-[var(--bg-hover)]`} style={{ borderColor: 'var(--border-main)' }}>
                <span className="flex min-w-0 items-center gap-1.5 pl-10 text-xs" style={{ color: level === 'NONE' ? 'var(--text-muted)' : 'var(--text-primary)' }}>
                  <span className="truncate">{t.label}</span>
                  {t.sensitive && (
                    <span className={TAG} style={{ backgroundColor: 'var(--color-warning-bg, #fdf3dc)', color: 'var(--color-warning-text, #b7791f)' }}>sensitive</span>
                  )}
                  {level === 'VIEW' && (
                    <span className={TAG} style={{ backgroundColor: 'var(--color-info-bg, #e8f0fe)', color: 'var(--color-info-text, #2563eb)' }}>read only</span>
                  )}
                  {level === 'NONE' && (
                    <span className={TAG} style={{ backgroundColor: 'var(--color-danger-bg, #fdecec)', color: 'var(--color-danger-text, #d93a3a)' }}>hidden</span>
                  )}
                </span>
                <span className="flex justify-center">
                  <Checkbox
                    aria-label={`View the ${t.label} tab`}
                    checked={level !== 'NONE'}
                    disabled={disabled || page === 'NONE'}
                    onChange={(on) => onChange([key], on ? 'VIEW' : 'NONE')}
                  />
                </span>
                <span className="flex justify-center">
                  <Checkbox
                    aria-label={`Edit the ${t.label} tab`}
                    checked={level === 'EDIT'}
                    disabled={disabled || page !== 'EDIT'}
                    onChange={(on) => onChange([key], on ? 'EDIT' : 'VIEW')}
                  />
                </span>
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}
