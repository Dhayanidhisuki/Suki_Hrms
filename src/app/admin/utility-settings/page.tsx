'use client';

import SingleConfigPage from '@/components/SingleConfigPage';
import type { FieldDef } from '@/components/ui';

const fields: FieldDef[] = [
  {
    name: 'financialYearStartMonth',
    label: 'Financial Year Starts In',
    type: 'select',
    required: true,
    defaultValue: 4,
    helpText: 'First month of the financial year — reports and statutory periods use this',
    options: [
      { label: 'January', value: 1 },
      { label: 'April', value: 4 },
      { label: 'July', value: 7 },
      { label: 'October', value: 10 },
    ],
  },
  {
    name: 'dateFormat',
    label: 'Date Format',
    type: 'select',
    required: true,
    defaultValue: 'DD-MM-YYYY',
    helpText: 'Display format for dates across the application',
    options: [
      { label: 'DD-MM-YYYY', value: 'DD-MM-YYYY' },
      { label: 'MM-DD-YYYY', value: 'MM-DD-YYYY' },
      { label: 'YYYY-MM-DD', value: 'YYYY-MM-DD' },
    ],
  },
  {
    name: 'currencyCode',
    label: 'Currency Code',
    type: 'text',
    required: true,
    defaultValue: 'INR',
    placeholder: 'INR',
    helpText: 'ISO currency code shown on salary and finance reports',
  },
  {
    name: 'defaultCountryCode',
    label: 'Default Country Code',
    type: 'text',
    required: true,
    defaultValue: '+91',
    placeholder: '+91',
    helpText: 'Applied to phone numbers entered without a country code',
  },
  {
    name: 'decimalPlaces',
    label: 'Decimal Places',
    type: 'number',
    required: true,
    min: 0,
    max: 4,
    defaultValue: 2,
    helpText: 'Decimal precision for currency amounts',
  },
  {
    name: 'weekOffDay',
    label: 'Weekly Off Day',
    type: 'select',
    required: true,
    defaultValue: 0,
    helpText: 'Default non-working day of the week',
    options: [
      { label: 'Sunday', value: 0 },
      { label: 'Monday', value: 1 },
      { label: 'Tuesday', value: 2 },
      { label: 'Wednesday', value: 3 },
      { label: 'Thursday', value: 4 },
      { label: 'Friday', value: 5 },
      { label: 'Saturday', value: 6 },
    ],
  },
  {
    name: 'isActive',
    label: 'Active',
    type: 'checkbox',
    defaultValue: true,
  },
];

export default function UtilitySettingsPage() {
  return (
    <SingleConfigPage
      title="Utility Settings"
      description="Company-level locale and formatting utilities — financial-year start, date/currency formats, weekly-off default."
      apiPath="/api/admin/utility-settings"
      fields={fields}
      statusLabel="Utilities"
    />
  );
}
