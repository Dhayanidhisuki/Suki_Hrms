'use client';

import { Suspense } from 'react';
import RemoteFieldModule, { type RemoteFieldType } from '@/components/remote-field/RemoteFieldModule';
import { WfhPanel } from '@/components/ess/remote-field/WfhPanel';
import { SiteVisitPanel } from '@/components/ess/remote-field/SiteVisitPanel';
import { WfhApprovalPanel } from '@/components/approvals/remote-field/WfhApprovalPanel';

// Two request services (WFH, Site Visit), then the WFH approval queue.
// Approval types are hidden for anyone who cannot approve them (flow-access),
// so employees see only the two request services.
const TYPES: RemoteFieldType[] = [
  {
    key: 'wfh',
    label: 'Work From Home',
    description: 'Apply to work remotely for a date range. Approved days are counted as present.',
    gatePath: '/ess/wfh',
    render: () => <WfhPanel />,
  },
  {
    key: 'visit',
    label: 'Site Visit',
    description: 'Record your check-in and check-out at client sites.',
    gatePath: '/ess/visit-log',
    render: () => <SiteVisitPanel />,
  },
  {
    key: 'wfh-approval',
    label: 'WFH Approvals',
    description: 'Work-from-home requests are reviewed by the Reporting Manager first, then finalized by HR.',
    gatePath: '/approvals/workforce/wfh',
    countHref: '/approvals/workforce/wfh',
    render: () => <WfhApprovalPanel />,
  },
];

export default function RemoteFieldPage() {
  return (
    <Suspense fallback={null}>
      <RemoteFieldModule eyebrow="Self Service" title="Remote & Field Work" types={TYPES} />
    </Suspense>
  );
}
