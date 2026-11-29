'use client';

import { Suspense } from 'react';
import RemoteFieldModule, { type RemoteFieldType } from '@/components/remote-field/RemoteFieldModule';
import { WfhPanel } from '@/components/ess/remote-field/WfhPanel';
import { SiteVisitPanel } from '@/components/ess/remote-field/SiteVisitPanel';
import { OnDutyPanel } from '@/components/ess/remote-field/OnDutyPanel';
import { WfhApprovalPanel } from '@/components/approvals/remote-field/WfhApprovalPanel';
import { OnDutyApprovalPanel } from '@/components/approvals/remote-field/OnDutyApprovalPanel';

// Three request services (WFH, On-Duty, Site Visit), then the approval queues.
// A company that does not use WFH or On-Duty puts that flow on Hold in
// Masters > Approval Chain, which hides its request and approval types here.
// Approval types are also hidden for anyone who cannot approve them.
const TYPES: RemoteFieldType[] = [
  {
    key: 'wfh',
    label: 'Work From Home',
    description: 'Apply to work remotely for a date range. Approved days are counted as present.',
    gatePath: '/ess/wfh',
    render: () => <WfhPanel />,
  },
  {
    key: 'on-duty',
    label: 'On-Duty (OD)',
    description: 'Apply for official work away from office, such as client implementation. Approved days are marked On-Duty.',
    gatePath: '/ess/on-duty',
    render: () => <OnDutyPanel />,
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
  {
    key: 'on-duty-approval',
    label: 'On-Duty Approvals',
    description: 'On-Duty requests are reviewed by the Reporting Manager first, then finalized by HR.',
    gatePath: '/approvals/workforce/on-duty',
    countHref: '/approvals/workforce/on-duty',
    render: () => <OnDutyApprovalPanel />,
  },
];

export default function RemoteFieldPage() {
  return (
    <Suspense fallback={null}>
      <RemoteFieldModule eyebrow="Self Service" title="Remote & Field Work" types={TYPES} />
    </Suspense>
  );
}
