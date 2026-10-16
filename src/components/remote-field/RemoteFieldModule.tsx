'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { EmptyState, PageHeader, SearchableSelect } from '@/components/ui';

export interface RemoteFieldType {
  key: string;
  label: string;
  description: string;
  /** The per-type page this replaces. Hidden when its flow is on Hold or the caller can't see it. */
  gatePath: string;
  /** Approval queues only: the key `/api/approvals/pending-counts` uses for this queue. */
  countHref?: string;
  render: () => ReactNode;
}

interface RemoteFieldModuleProps {
  eyebrow: string;
  title: string;
  types: RemoteFieldType[];
}

/**
 * One module with a type dropdown. Each type renders its existing panel
 * unchanged; the dropdown only picks which one is on screen. The choice lives
 * in `?type=` so reloads, links and Back keep their place.
 */
export default function RemoteFieldModule({ eyebrow, title, types }: RemoteFieldModuleProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [hidden, setHidden] = useState<Set<string> | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});

  useEffect(() => {
    let cancelled = false;
    fetch('/api/approvals/flow-access')
      .then((r) => (r.ok ? r.json() : { hidden: [] }))
      .then((j: { hidden?: string[] }) => {
        if (!cancelled) setHidden(new Set(j.hidden ?? []));
      })
      .catch(() => {
        if (!cancelled) setHidden(new Set());
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const needsCounts = types.some((t) => t.countHref);
  useEffect(() => {
    if (!needsCounts) return;
    let cancelled = false;
    fetch('/api/approvals/pending-counts')
      .then((r) => (r.ok ? r.json() : { counts: {} }))
      .then((j: { counts?: Record<string, number> }) => {
        if (!cancelled) setCounts(j.counts ?? {});
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [needsCounts]);

  const available = types.filter((t) => !hidden?.has(t.gatePath));
  const requested = searchParams.get('type');
  const current = available.find((t) => t.key === requested) ?? available[0];

  const selectType = (key: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('type', key);
    params.delete('open');
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={eyebrow}
        title={title}
        description={current?.description}
        actions={
          available.length > 0 ? (
            <div className="w-64">
              <SearchableSelect
                value={current?.key}
                options={available.map((t) => ({
                  value: t.key,
                  label: t.countHref && counts[t.countHref] ? `${t.label} (${counts[t.countHref]})` : t.label,
                }))}
                onChange={(v) => selectType(String(v))}
              />
            </div>
          ) : undefined
        }
      />

      {current ? (
        current.render()
      ) : hidden ? (
        <EmptyState title="Nothing to show here" description="None of these request types are open to you right now." />
      ) : null}
    </div>
  );
}
