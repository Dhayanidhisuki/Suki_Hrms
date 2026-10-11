'use client';

import { useEffect, useState } from 'react';
import SingleConfigPage from '@/components/SingleConfigPage';
import type { FieldDef } from '@/components/ui';
import { fetchEmployeeRefs, toReportingManagerOptions } from '@/lib/employee-form-fields';

/**
 * Company visitor & gate settings (BRD §2): QR defaults, the emergency
 * walk-in exception policy, gate-photo requirement, overdue escalation.
 */
export default function VisitorSettingsPage() {
  const [employeeOptions, setEmployeeOptions] = useState<{ label: string; value: string | number }[]>([]);

  useEffect(() => {
    fetchEmployeeRefs().then((list) => setEmployeeOptions(toReportingManagerOptions(list))).catch(() => {});
  }, []);

  const fields: FieldDef[] = [
    {
      name: 'defaultQrValidMinutes',
      label: 'Default QR Validity (minutes)',
      type: 'number',
      required: true,
      min: 15,
      max: 43200,
      defaultValue: 1440,
      helpText: 'Used when a pass does not specify its own QR validity',
    },
    {
      name: 'defaultQrMaxScans',
      label: 'Default Max QR Scans',
      type: 'number',
      required: true,
      min: 1,
      max: 500,
      defaultValue: 10,
      helpText: 'Max permitted scans per pass when not set on the pass',
    },
    {
      name: 'earlyCheckInGraceMinutes',
      label: 'Early Check-In Grace (minutes)',
      type: 'number',
      min: 0,
      max: 240,
      defaultValue: 0,
      helpText: 'Security may check a visitor in this many minutes before the approved window opens',
    },
    {
      name: 'checkOutGraceMinutes',
      label: 'Check-Out Grace (minutes)',
      type: 'number',
      min: 0,
      max: 480,
      defaultValue: 0,
      helpText: 'Check-out scan stays valid this long past the approved end time; beyond it a QR extension is needed',
    },
    {
      name: 'checkoutReminderMinutes',
      label: 'Checkout Reminder Lead (minutes)',
      type: 'number',
      min: 0,
      max: 240,
      defaultValue: 30,
      helpText: 'Visitor is emailed a check-out reminder this many minutes before the planned out-time (0 = off)',
    },
    {
      name: 'allowEmergencyWalkIn',
      label: 'Allow Emergency Walk-In',
      type: 'checkbox',
      defaultValue: false,
      helpText: 'When on, walk-in passes are admitted as APPROVED immediately; when off they await approval',
    },
    {
      name: 'photoRequiredOnCheckIn',
      label: 'Photo Required at Check-In',
      type: 'checkbox',
      defaultValue: true,
      helpText: 'Security must capture a live visitor photo before inward — it lands on the mini pass',
    },
    {
      name: 'overdueEscalationEmpId',
      label: 'Overdue Escalation Contact',
      type: 'select',
      options: employeeOptions,
      helpText: 'Alerted (with host and security) when a visitor stays past their departure time',
    },
  ];

  return (
    <SingleConfigPage
      title="Visitor & Gate Settings"
      description="Company-level pass validity defaults, emergency walk-in policy, and escalation contact."
      apiPath="/api/visitor/config"
      fields={fields}
    />
  );
}
