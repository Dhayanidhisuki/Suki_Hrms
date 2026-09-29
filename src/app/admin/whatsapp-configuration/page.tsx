'use client';

import SingleConfigPage from '@/components/SingleConfigPage';
import type { FieldDef } from '@/components/ui';

const fields: FieldDef[] = [
  {
    name: 'provider',
    label: 'Provider',
    type: 'select',
    required: true,
    defaultValue: 'NONE',
    helpText: 'WhatsApp Business API provider — API credentials live in environment config, never stored here',
    options: [
      { label: 'Not Configured', value: 'NONE' },
      { label: 'Meta Cloud API', value: 'META_CLOUD' },
      { label: 'Twilio', value: 'TWILIO' },
      { label: 'Gupshup', value: 'GUPSHUP' },
    ],
  },
  {
    name: 'businessPhoneNumber',
    label: 'Business Phone Number',
    type: 'text',
    placeholder: 'e.g. 919876543210',
    helpText: 'The WhatsApp Business number messages are sent from',
  },
  {
    name: 'phoneNumberId',
    label: 'Phone Number ID',
    type: 'text',
    placeholder: 'Provider-side sender ID',
    helpText: 'The provider-assigned ID for the sending number (Meta phone_number_id / Gupshup app ID)',
  },
  {
    name: 'displayName',
    label: 'Display Name',
    type: 'text',
    placeholder: 'e.g. Suki HRMS',
    helpText: 'Name recipients see on the sender profile',
  },
  {
    name: 'defaultCountryCode',
    label: 'Default Country Code',
    type: 'text',
    required: true,
    defaultValue: '+91',
    placeholder: '+91',
    helpText: 'Applied when an employee mobile number has no country code',
  },
  {
    name: 'notifyPayslip',
    label: 'Payslip Notifications',
    type: 'checkbox',
    defaultValue: false,
    helpText: 'Send payslip-ready notifications over WhatsApp',
  },
  {
    name: 'notifyLeaveStatus',
    label: 'Leave Status Notifications',
    type: 'checkbox',
    defaultValue: false,
    helpText: 'Send leave application approve/reject notifications over WhatsApp',
  },
  {
    name: 'notifyAttendance',
    label: 'Attendance Notifications',
    type: 'checkbox',
    defaultValue: false,
    helpText: 'Send attendance exception / mispunch notifications over WhatsApp',
  },
  {
    name: 'isActive',
    label: 'Channel Active',
    type: 'checkbox',
    defaultValue: false,
    helpText: 'Master switch — when off, no WhatsApp messages are queued at all',
  },
];

export default function WhatsAppConfigurationPage() {
  return (
    <SingleConfigPage
      title="WhatsApp Configuration"
      description="WhatsApp notification channel — provider and sender settings. API credentials are environment-level secrets and are never stored here."
      apiPath="/api/admin/whatsapp-configuration"
      fields={fields}
      statusLabel="Channel Settings"
    />
  );
}
