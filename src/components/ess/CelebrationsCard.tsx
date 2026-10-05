'use client';

import { useEffect, useState } from 'react';
import { Cake, Award, PartyPopper } from 'lucide-react';
import { EmptyState, SectionCard, Spinner } from '@/components/ui';

interface Celebration {
  employeeId: number;
  employeeCode: string;
  name: string;
  type: 'BIRTHDAY' | 'ANNIVERSARY';
  date: string;
  years: number | null;
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '—';
}

function fmtWhen(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.round((d.getTime() - today.getTime()) / 86_400_000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Tomorrow';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

/**
 * ESS dashboard widget — birthdays and work anniversaries in the next 7 days,
 * company-wide. Self-fetching so it can be dropped next to Announcements
 * without the parent dashboard's data-loading plumbing.
 */
export function CelebrationsCard() {
  const [items, setItems] = useState<Celebration[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch('/api/workforce/celebrations');
        const json = res.ok ? await res.json() : { data: [] };
        if (!cancelled) setItems(json.data ?? []);
      } catch {
        if (!cancelled) setItems([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <SectionCard
      title={
        <span className="flex items-center gap-2">
          <PartyPopper size={15} strokeWidth={2} style={{ color: 'var(--text-primary)' }} />
          Celebrations
        </span>
      }
    >
      {items === null ? (
        <div className="flex justify-center py-8">
          <Spinner />
        </div>
      ) : items.length === 0 ? (
        <EmptyState compact title="No birthdays or anniversaries in the next 7 days." />
      ) : (
        <div className="mt-4 space-y-2">
          {items.map((c) => {
            const tone = c.type === 'BIRTHDAY' ? 'var(--color-info-bg)' : 'var(--color-success-bg)';
            const Icon = c.type === 'BIRTHDAY' ? Cake : Award;
            return (
              <div
                key={`${c.type}-${c.employeeId}`}
                className="flex items-center gap-3 rounded-xl border px-3 py-2.5"
                style={{ borderColor: 'var(--border-main)', background: tone }}
              >
                <div
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold"
                  style={{ background: 'var(--bg-card)', color: 'var(--text-primary)' }}
                >
                  {initials(c.name)}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {c.name}
                  </p>
                  <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {c.type === 'BIRTHDAY' ? 'Birthday' : `${c.years} year${c.years === 1 ? '' : 's'} with us`}
                  </p>
                </div>
                <Icon size={16} strokeWidth={2} style={{ color: 'var(--text-secondary)' }} />
                <span className="shrink-0 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {fmtWhen(c.date)}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </SectionCard>
  );
}
