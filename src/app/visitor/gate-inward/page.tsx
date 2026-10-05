'use client';

import { useState } from 'react';
import { Tabs } from '@/components/ui';
import GatePassList from '@/components/visitor/GatePassList';
import GNRList from '@/components/visitor/GNRList';
import GateScanBox from '@/components/visitor/GateScanBox';

export default function GateInwardPage() {
  const [tab, setTab] = useState<'visitor' | 'material'>('visitor');
  const toggle = (
    <Tabs
      variant="segmented"
      active={tab}
      onChange={setTab}
      tabs={[
        { key: 'visitor', label: 'Visitor' },
        { key: 'material', label: 'Material Inward' },
      ]}
    />
  );

  return (
    <div className="space-y-4">
      {tab === 'visitor' ? (
        <>
          <GateScanBox mode="check-in" />
          <GatePassList
            title="Gate Inward"
            subtitle="Approved visitors awaiting entry"
            defaultStatus="APPROVED"
            primaryAction="check-in"
            showAdd={false}
            allowWalkIn
            headerAction={toggle}
          />
        </>
      ) : (
        <GNRList
          title="Material Inward"
          subtitle="Record material gate inward"
          defaultStatus="GNR_CREATED"
          primaryAction="inward"
          showAdd={false}
          headerAction={toggle}
        />
      )}
    </div>
  );
}
