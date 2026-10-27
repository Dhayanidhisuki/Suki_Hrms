'use client';

import RecruitmentMasterPage, { type MasterRow } from '@/components/recruitment/RecruitmentMasterPage';
import type { Column, FieldDef } from '@/components/ui';

const CHANNEL_TYPES = ['Job Portal', 'Social Media', 'Referral', 'Direct', 'Campus', 'Agency', 'Online', 'Other'].map((t) => ({ label: t, value: t }));

const fields = (): FieldDef[] => [
  { name: 'channelCode', label: 'Channel Code', type: 'text', required: true, placeholder: 'e.g. NAUKRI', maxLength: 20 },
  { name: 'channelName', label: 'Channel Name', type: 'text', required: true, placeholder: 'e.g. Naukri.com', maxLength: 100 },
  { name: 'channelType', label: 'Channel Type', type: 'select', required: true, options: CHANNEL_TYPES },
  { name: 'notes', label: 'Notes', type: 'textarea', maxLength: 500 },
];

const columns = (): Column<MasterRow>[] => [
  { key: 'channelCode', label: 'Code', sortable: true, className: 'font-medium' },
  { key: 'channelName', label: 'Channel', sortable: true },
  { key: 'channelType', label: 'Type' },
];

export default function Page() {
  return (
    <RecruitmentMasterPage
      title="Sourcing Channels"
      subtitle="Where candidates come from — used by the Pipeline source filter and the source-wise report."
      noun="Sourcing Channel"
      autoCode="channelCode"
      apiPath="/api/masters/sourcing-channels"
      fields={fields}
      columns={columns}
    />
  );
}
