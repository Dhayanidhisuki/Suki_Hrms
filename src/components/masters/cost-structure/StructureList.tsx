/** One of the two lists on Cost Centres & Projects — a row per master, with its employee count. */

'use client';

import { Button, EmptyState, SectionCard, StatusBadge } from '@/components/ui';

export interface StructureItem {
  id: number;
  code: string | null;
  name: string;
  sub: string | null;
  isActive: boolean;
  count: number;
}

interface Props {
  title: string;
  addLabel: string;
  items: StructureItem[];
  /** Last row: the employees not on any item. Hidden while the list is filtered. */
  noneLabel: string;
  noneCount: number;
  filtered: boolean;
  selectedId: number | null;
  onPick: (id: number) => void;
  onAdd?: () => void;
}

export default function StructureList({ title, addLabel, items, noneLabel, noneCount, filtered, selectedId, onPick, onAdd }: Props) {
  const rows: StructureItem[] =
    noneCount > 0 && !filtered ? [...items, { id: 0, code: null, name: noneLabel, sub: null, isActive: true, count: noneCount }] : items;

  return (
    <SectionCard flush title={title} count={items.length} actions={onAdd && <Button size="sm" onClick={onAdd}>+ {addLabel}</Button>}>
      {items.length === 0 && (
        <EmptyState
          compact
          title={filtered ? 'Nothing matches' : `No ${title.toLowerCase()} yet`}
          description={filtered ? 'Clear the search or the status filter.' : undefined}
        />
      )}
      <ul className="max-h-[min(52vh,460px)] overflow-y-auto">
        {rows.map((item) => {
          const on = item.id === selectedId;
          const nameColor = item.id === 0 ? 'var(--color-warning-text)' : on ? 'var(--primary)' : 'var(--text-primary)';
          return (
            <li key={item.id} className="border-t first:border-t-0" style={{ borderColor: 'var(--border-main)' }}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => onPick(item.id)}
                className={`flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors ${on ? '' : 'hover:bg-[var(--bg-hover)]'}`}
                style={on ? { backgroundColor: 'var(--primary-light)' } : undefined}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium" style={{ color: nameColor }}>{item.name}</span>
                  {(item.code || item.sub) && (
                    <span className="block truncate text-xs" style={{ color: 'var(--text-muted)' }}>{[item.code, item.sub].filter(Boolean).join(' · ')}</span>
                  )}
                </span>
                {!item.isActive && <StatusBadge tone="neutral">Inactive</StatusBadge>}
                <span
                  className="shrink-0 text-sm tabular-nums"
                  style={{ color: item.count ? 'var(--text-secondary)' : 'var(--text-muted)' }}
                  title="Employees"
                >
                  {item.count}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </SectionCard>
  );
}
