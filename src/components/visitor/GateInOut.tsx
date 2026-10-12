'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Tabs } from '@/components/ui';
import GatePassList from '@/components/visitor/GatePassList';
import GNRList from '@/components/visitor/GNRList';
import { LogIn, LogOut } from 'lucide-react';

/** Shared Gate Inward/Outward — one page, Inward ↔ Outward slider, inner
 *  Visitor/Material tabs. The two nav leaves open this on their own side. */
export default function GateInOut({ initial = 'inward' }: { initial?: 'inward' | 'outward' }) {
  const router = useRouter();
  const dir = initial;
  const [sub, setSub] = useState<'visitor' | 'material'>('visitor');

  const innerTabs = (
    <Tabs
      variant="segmented"
      active={sub}
      onChange={setSub}
      tabs={[
        { key: 'visitor', label: 'Visitor' },
        { key: 'material', label: dir === 'inward' ? 'Material Inward' : 'Material Outward' },
      ]}
    />
  );

  return (
    <div className="space-y-4">
      {/* Inward ↔ Outward slider */}
      <div className="flex gap-2">
        {([
          { key: 'inward' as const, label: 'Gate Inward', icon: LogIn },
          { key: 'outward' as const, label: 'Gate Outward', icon: LogOut },
        ]).map((d) => (
          <button
            key={d.key}
            type="button"
            onClick={() => {
              if (d.key !== dir) {
                // Navigate instead of just flipping state — the other leaf
                // lights up in the sidebar and the list remounts with the
                // right status filter (no stale inward rows on outward).
                router.push(d.key === 'inward' ? '/visitor/gate-inward' : '/visitor/gate-outward');
              }
            }}
            className="flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors"
            style={
              dir === d.key
                ? { backgroundColor: 'var(--primary)', color: '#fff' }
                : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)', border: '1px solid var(--border-main)' }
            }
          >
            <d.icon className="h-4 w-4" />
            {d.label}
          </button>
        ))}
      </div>

      {dir === 'inward' ? (
        sub === 'visitor' ? (
          <GatePassList
            key="inward"
            title="Gate Inward"
            subtitle="Approved visitors awaiting entry"
            defaultStatus="APPROVED"
            primaryAction="check-in"
            showAdd={false}
            allowWalkIn
            headerAction={innerTabs}
          />
        ) : (
          <GNRList
            title="Material Inward"
            subtitle="Record material gate inward"
            defaultStatus="GNR_CREATED"
            primaryAction="inward"
            showAdd={false}
            headerAction={innerTabs}
          />
        )
      ) : (
        sub === 'visitor' ? (
          <GatePassList
            key="outward"
            title="Gate Outward"
            subtitle="Visitors currently on premises"
            defaultStatus="CHECKED_IN"
            primaryAction="check-out"
            showAdd={false}
            headerAction={innerTabs}
          />
        ) : (
          <GNRList
            title="Material Outward"
            subtitle="Authorize and record material gate outward"
            defaultMovementType="MATERIAL_OUTWARD"
            primaryAction="outward"
            showAdd={false}
            headerAction={innerTabs}
          />
        )
      )}
    </div>
  );
}
