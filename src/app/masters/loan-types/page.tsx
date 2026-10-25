/**
 * Loan Master. KUN BRD review (2026-09-10): added Minimum/Maximum Slab —
 * the sanctionable amount range for this loan type.
 */

'use client';

import SimpleMasterPage from '@/components/SimpleMasterPage';

export default function LoanTypesPage() {
  return (
    <SimpleMasterPage
      title="Loan Types"
      apiPath="/api/masters/loan-types"
      mastersGroup="definition"
      autoCode
      detailFields={[
        { name: 'minAmount', label: 'Minimum Slab', type: 'number', min: 0, placeholder: 'e.g. 5000' },
        { name: 'maxAmount', label: 'Maximum Slab', type: 'number', min: 0, placeholder: 'e.g. 100000' },
        { name: 'maxPercentOfNetSalary', label: 'Max % of Monthly Net Salary', type: 'number', min: 0, placeholder: 'e.g. 50 (salary advance cap)' },
      ]}
      extraColumns={[
        {
          key: 'slab',
          label: 'Slab (Min / Max)',
          render: (row) => `${(row.minAmount as number | null) ?? '—'} / ${(row.maxAmount as number | null) ?? '—'}`,
        },
        {
          key: 'maxPercentOfNetSalary',
          label: 'Max % of Net Salary',
          render: (row) => (row.maxPercentOfNetSalary != null ? `${row.maxPercentOfNetSalary}%` : '—'),
        },
      ]}
      extraInitialValues={(row) => ({
        maxPercentOfNetSalary: (row.maxPercentOfNetSalary as number | null | undefined) ?? '',
        minAmount: (row.minAmount as number | null | undefined) ?? '',
        maxAmount: (row.maxAmount as number | null | undefined) ?? '',
      })}
    />
  );
}
