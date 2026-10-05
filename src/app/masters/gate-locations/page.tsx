'use client';

import SimpleMasterPage from '@/components/SimpleMasterPage';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';

export default function GateLocationsPage() {
  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Organization" />
      <SimpleMasterPage
        title="Gate Locations"
        apiPath="/api/masters/gate-locations"
        mastersGroup="org"
        autoCode
        nameLabel="Gate Name"
        namePlaceholder="e.g. Main Gate"
      />
    </div>
  );
}
