'use client';

import { useState } from 'react';
import { Tabs } from '@/components/ui';
import GatePassList from '@/components/visitor/GatePassList';
import GNRList from '@/components/visitor/GNRList';

export default function GateOutwardPage() {
  const [tab, setTab] = useState<'visitor' | 'material'>('visitor');
  const toggle = (
    <Tabs
      variant="segmented"
      active={tab}
      onChange={setTab}
      tabs={[
        { key: 'visitor', label: 'Visitor' },
        { key: 'material', label: 'Material Outward' },
      ]}
    />
  );

  return (
    <div className="space-y-4">
      {tab === 'visitor' ? (
        <GatePassList
          title="Gate Outward"
          subtitle="Visitors currently on premises"
          defaultStatus="CHECKED_IN"
          primaryAction="check-out"
          showAdd={false}
          headerAction={toggle}
        />
      ) : (
        <GNRList
          title="Material Outward"
          subtitle="Authorize and record material gate outward"
          defaultMovementType="MATERIAL_OUTWARD"
          primaryAction="outward"
          showAdd={false}
          headerAction={toggle}
        />
      )}
    </div>
  );
}
