'use client';

import SingleConfigPage from '@/components/SingleConfigPage';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import type { FieldDef } from '@/components/ui';
import { Fingerprint, ReceiptIndianRupee } from 'lucide-react';

const DEDUCT_DAY_OPTIONS = [
  { value: '0', label: '0 (no deduction)' },
  { value: '0.25', label: '0.25 day' },
  { value: '0.5', label: '0.5 day' },
  { value: '0.75', label: '0.75 day' },
  { value: '1', label: '1 day' },
];

export default function MispunchPolicyPage() {
  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Workforce" />
      <SingleConfigPage
        title="Mis-Punch Policy"
        icon={<Fingerprint />}
        description="How far back an employee can request a punch correction, one shared monthly limit for missing-punch and wrong-time requests, and what a missing punch left uncorrected costs."
        apiPath="/api/masters/mispunch-policy"
        sections={[
          {
            title: 'Request limit',
            description: 'One shared count per salary month for the request types ticked below. HR corrections from Edit this day never use it.',
            icon: <Fingerprint />,
            fields: [
              { name: 'maxBackdateDays', label: 'Max Back-dated Days', type: 'number', required: true, min: 0, defaultValue: 60, helpText: 'A correction cannot be requested for a date older than this many days.' },
              { name: 'maxRequestsPerMonth', label: 'Max Requests Per Month', type: 'number', required: true, min: 0, defaultValue: 15, helpText: 'Shared by the request types ticked below, per salary month.' },
              { name: 'countMissingPunch', label: 'Missing punch requests count', type: 'checkbox', defaultValue: true, helpText: 'In or out punch not recorded.' },
              { name: 'countWrongTime', label: 'Wrong punch time requests count', type: 'checkbox', defaultValue: true, helpText: 'Both punches recorded, but a time is wrong.' },
              { name: 'countRejected', label: 'Rejected requests use up a slot', type: 'checkbox', defaultValue: false, helpText: 'Off: a rejected request gives the slot back.' },
              { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
            ] as FieldDef[],
          },
          {
            title: 'Uncorrected missing punch',
            description: 'Applied when the month is finalised, to missing-punch days still open. Default: each one is a full day unpaid.',
            icon: <ReceiptIndianRupee />,
            fields: [
              {
                name: 'mpDeductMode', label: 'Deduct', type: 'select', required: true, defaultValue: 'DAY',
                options: [{ value: 'DAY', label: 'For each missing-punch day' }, { value: 'GROUP', label: 'For every group of missing-punch days' }],
                helpText: 'Example of a group: every 3 missing punches = 0.5 day.',
              },
              { name: 'mpDeductDays', label: 'Salary days deducted', type: 'select', required: true, defaultValue: '1', options: DEDUCT_DAY_OPTIONS, helpText: 'Per day, or per group.' },
              { name: 'mpGroupSize', label: 'Group size (missing-punch days)', type: 'number', min: 1, max: 31, defaultValue: 3, showIf: (v) => v.mpDeductMode === 'GROUP', helpText: 'Days left over below a full group are not deducted.' },
              { name: 'mpFreeDays', label: 'Free missing-punch days per month', type: 'number', min: 0, max: 31, defaultValue: 0, helpText: 'This many are ignored before the deduction starts.' },
              { name: 'mpOffDayPaid', label: 'Missing punch on a week-off or holiday stays paid', type: 'checkbox', defaultValue: false, helpText: 'A stray punch on an off day does not cost salary.' },
            ] as FieldDef[],
          },
        ]}
      />
    </div>
  );
}
