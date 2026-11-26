'use client';

import SingleConfigPage from '@/components/SingleConfigPage';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import type { FieldDef } from '@/components/ui';
import { CalendarClock, Wallet } from 'lucide-react';

const encashes = (v: Record<string, unknown>) => v.unusedAction === 'ENCASH_ONLY' || v.unusedAction === 'EITHER';

export default function CompOffPolicyPage() {
  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Workforce" />
      <SingleConfigPage
        title="Comp-Off Policy"
        icon={<CalendarClock />}
        description="Defines how compensatory off is earned and approved, how long it can be used, and whether the employee can take it as leave, ask for cash, or either. When no policy exists, comp-off is disabled."
        apiPath="/api/masters/comp-off-policy"
        sections={[
          {
            title: 'Earning & Approval',
            description: 'How a comp-off day is credited, and whether it needs sign-off.',
            icon: <CalendarClock />,
            fields: [
              { name: 'minQualifyingHours', label: 'Min Qualifying OT Hours', type: 'number', required: true, min: 0, defaultValue: 4, helpText: 'Minimum hours worked on a weekly-off/holiday to earn 1 comp-off day.' },
              { name: 'qualifyingDayTypes', label: 'Qualifying Day Types', type: 'text', required: true, defaultValue: 'WEEKLY_OFF,HOLIDAY', helpText: 'Comma-separated day types that qualify (WEEKLY_OFF, HOLIDAY).' },
              { name: 'requiresApproval', label: 'Requires Approval', type: 'checkbox', defaultValue: true, helpText: 'Whether comp-off credit requires HR approval.' },
              { name: 'autoCreditOnApproval', label: 'Auto-Credit on OT Approval', type: 'checkbox', defaultValue: true, helpText: 'Automatically credit comp-off when OT is approved as COMP_OFF.' },
            ] as FieldDef[],
          },
          {
            title: 'Unused comp-off',
            description: 'What the employee may do with a comp-off day before its use-by date. Not used and not requested by then = the day lapses (removed, no pay).',
            icon: <Wallet />,
            fields: [
              { name: 'useWithinDays', label: 'Use within (days)', type: 'number', min: 1, max: 730, placeholder: 'e.g. 30', helpText: 'Counted from the day worked. Blank = no use-by date, nothing lapses.' },
              { name: 'requestCloseDays', label: 'Requests close (days before use-by)', type: 'number', min: 0, max: 60, defaultValue: 0, helpText: 'Gives approvers time to decide before the day lapses.' },
              {
                name: 'unusedAction', label: 'Employee can', type: 'select', required: true, defaultValue: 'LEAVE_ONLY', span: 'full',
                options: [
                  { value: 'LEAVE_ONLY', label: 'Take leave only (no cash)' },
                  { value: 'ENCASH_ONLY', label: 'Ask for cash only (no leave)' },
                  { value: 'EITHER', label: 'Either — the employee chooses leave or cash' },
                ],
                helpText: 'A cash request goes to the reporting manager, then HR, and is paid in the next payroll.',
              },
              {
                name: 'encashRateBasis', label: 'Cash per day', type: 'select', defaultValue: 'GROSS', showIf: encashes,
                options: [
                  { value: 'GROSS', label: "One day's gross (monthly gross ÷ days in the month)" },
                  { value: 'BASIC', label: "One day's basic (basic ÷ days in the month)" },
                  { value: 'FLAT', label: 'Flat amount per day' },
                ],
              },
              { name: 'encashmentRatePerDay', label: 'Flat amount per day (₹)', type: 'number', min: 0, step: '0.01', showIf: (v) => encashes(v) && v.encashRateBasis === 'FLAT', requiredIf: (v) => encashes(v) && v.encashRateBasis === 'FLAT' },
              { name: 'expiryMonths', label: 'Old expiry (months)', type: 'number', required: true, min: 0, defaultValue: 3, helpText: 'Used only by the old year-end expiry. Use within (days) above replaces it.' },
              { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
            ] as FieldDef[],
          },
        ]}
      />
    </div>
  );
}
