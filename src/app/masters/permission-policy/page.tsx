'use client';

/**
 * Attendance Rules › Permission (2026-11-27): the permission allowance, next to
 * the LOM and missed-punch rules it works with. Same API as the allowance box
 * on Workforce › Permission, which keeps the month's usage list.
 */

import Link from 'next/link';
import { Clock } from 'lucide-react';
import SingleConfigPage from '@/components/SingleConfigPage';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import type { FieldDef } from '@/components/ui';

export default function PermissionPolicyMasterPage() {
  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Workforce" />
      <SingleConfigPage
        title="Permission"
        icon={<Clock />}
        description="Short time off during the working day without using leave. Late minutes are taken from the permission allowance before any LOM cut; unused permission an employee did not need goes back to the allowance."
        apiPath="/api/masters/permission-policy"
        sections={[
          {
            title: 'Allowance',
            description: 'Free permission hours each employee gets per salary month.',
            icon: <Clock />,
            fields: [
              { name: 'freeHoursPerMonth', label: 'Free permission hours a month', type: 'number', required: true, min: 0, max: 24, step: '0.5', defaultValue: 2, helpText: 'Time beyond this is counted as LOM minutes.' },
            ] as FieldDef[],
          },
        ]}
      />
      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
        Who used how much this month: <Link href="/workforce/permission" className="underline" style={{ color: 'var(--primary)' }}>Workforce › Permission</Link>.
      </p>
    </div>
  );
}
