/**
 * ESS dashboard → My Assets: the company assets the employee holds now
 * (type, make / model, serial number, since when, and the return date when
 * one is set — red once it has passed). The full list, returned ones
 * included, is ESS → Profile → Assets.
 */

'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Package } from 'lucide-react';
import { EmptyState, SectionCard, Spinner } from '@/components/ui';
import { formatDate } from '@/lib/format-date';

interface HeldAsset {
  id: number;
  assetTypeName: string;
  serialNumber: string | null;
  make: string | null;
  model: string | null;
  allocatedDate: string;
  expectedReturnDate: string | null;
}

const SHOWN = 5;

export function MyAssetsCard() {
  const [items, setItems] = useState<HeldAsset[] | null>(null);
  const [returnedCount, setReturnedCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch('/api/ess/my-assets');
        const json = res.ok ? await res.json() : { data: [] };
        if (cancelled) return;
        setItems(json.data ?? []);
        setReturnedCount(json.returnedCount ?? 0);
      } catch {
        if (!cancelled) setItems([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const today = new Date().toISOString().slice(0, 10);

  return (
    <SectionCard
      title={
        <span className="flex items-center gap-2">
          <Package size={15} strokeWidth={2} style={{ color: 'var(--text-primary)' }} />
          My Assets
          {items && items.length > 0 && (
            <span className="text-xs font-normal" style={{ color: 'var(--text-muted)' }}>({items.length} with you)</span>
          )}
        </span>
      }
      actions={
        <Link href="/ess/profile?tab=assets" className="text-xs font-semibold underline" style={{ color: 'var(--text-primary)' }}>
          View all
        </Link>
      }
    >
      {items === null ? (
        <div className="flex justify-center py-8">
          <Spinner />
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          compact
          title="No company assets are with you right now."
          description={returnedCount > 0 ? `${returnedCount} returned — see Profile → Assets.` : undefined}
        />
      ) : (
        <div className="mt-4 space-y-2">
          {items.slice(0, SHOWN).map((a) => {
            const overdue = !!a.expectedReturnDate && a.expectedReturnDate.slice(0, 10) < today;
            const detail = [[a.make, a.model].filter(Boolean).join(' '), a.serialNumber ? `S/N ${a.serialNumber}` : ''].filter(Boolean).join(' · ');
            return (
              <div key={a.id} className="flex items-center gap-3 rounded-xl border px-3 py-2.5" style={{ borderColor: 'var(--border-main)' }}>
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full" style={{ background: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>
                  <Package size={15} strokeWidth={2} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>{a.assetTypeName}</p>
                  {detail && <p className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>{detail}</p>}
                </div>
                <div className="shrink-0 text-right text-[11px]">
                  <p style={{ color: 'var(--text-muted)' }}>Since {formatDate(a.allocatedDate)}</p>
                  {a.expectedReturnDate && (
                    <p style={{ color: overdue ? 'var(--color-danger)' : 'var(--text-muted)', fontWeight: overdue ? 600 : 400 }}>
                      {overdue ? 'Return overdue' : 'Return by'} {formatDate(a.expectedReturnDate)}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
          {items.length > SHOWN && (
            <p className="pt-1 text-center text-[11px]" style={{ color: 'var(--text-muted)' }}>
              + {items.length - SHOWN} more — View all
            </p>
          )}
        </div>
      )}
    </SectionCard>
  );
}
