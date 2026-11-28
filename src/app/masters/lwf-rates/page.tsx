'use client';

import SlabPage from '@/components/SlabPage';
import type { Column, FieldDef } from '@/components/ui';
import { codeField, AUTO_CODE_HELP } from '@/components/ui/codeField';
import { Card, PlainWords, inr } from '@/components/masters-ui/SideCards';

// Code is optional on Add (blank → the server assigns LWF001, LWF002…), required and editable on Edit.
const fields = (isEditing: boolean): FieldDef[] => [
  isEditing
    ? { name: 'code', label: 'Code', type: 'text', required: true, placeholder: 'e.g. LWF-MH', helpText: 'Unique code for this LWF rate' }
    : codeField({ helpText: `e.g. LWF-MH. ${AUTO_CODE_HELP}` }),
  { name: 'state', label: 'State', type: 'text', required: true, placeholder: 'e.g. Maharashtra' },
  { name: 'employeeRate', label: 'Employee Rate', type: 'number', required: true, step: '0.01', min: 0, helpText: 'Flat amount or % of gross (per rate type)' },
  { name: 'employerRate', label: 'Employer Rate', type: 'number', required: true, step: '0.01', min: 0 },
  { name: 'rateType', label: 'Rate Type', type: 'select', required: true, defaultValue: 'FLAT', options: [
    { label: 'Flat Amount', value: 'FLAT' },
    { label: 'Percent of Gross', value: 'PERCENT' },
  ] },
  { name: 'frequency', label: 'Frequency', type: 'select', required: true, defaultValue: 'MONTHLY', options: [
    { label: 'Monthly', value: 'MONTHLY' },
    { label: 'Half-Yearly', value: 'HALF_YEARLY' },
    { label: 'Yearly', value: 'YEARLY' },
  ] },
  { name: 'deductionMonth', label: 'Deduction Month', type: 'number', required: true, min: 1, max: 12, defaultValue: 1, helpText: 'For half-yearly/yearly: which month (1-12) to deduct' },
  { name: 'effectiveFrom', label: 'Effective From', type: 'date', required: true },
  { name: 'effectiveTo', label: 'Effective To', type: 'date', helpText: 'Leave blank for currently active' },
  { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
];

interface LwfRateRow {
  id: number;
  code: string; // SlabPage requires this field; we use state as the code
  state: string;
  employeeRate: number;
  employerRate: number;
  rateType: string;
  frequency: string;
  deductionMonth: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  isActive: boolean;
  [key: string]: unknown;
}

const columns: Column<LwfRateRow>[] = [
  { key: 'state', label: 'State', sortable: true, className: 'font-medium' },
  { key: 'employeeRate', label: 'Employee Rate' },
  { key: 'employerRate', label: 'Employer Rate' },
  { key: 'rateType', label: 'Type' },
  { key: 'frequency', label: 'Frequency' },
];

const FILTER_COLUMNS = [{ key: 'state', label: 'States' }];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function howOften(r: LwfRateRow): string {
  if (r.frequency === 'MONTHLY') return 'monthly';
  const month = MONTHS[Number(r.deductionMonth) - 1] ?? `month ${r.deductionMonth}`;
  return `${r.frequency === 'HALF_YEARLY' ? 'half-yearly' : 'yearly'}, in ${month}`;
}

function amount(r: LwfRateRow, v: unknown): string {
  return r.rateType === 'PERCENT' ? `${Number(v)}%` : inr(Number(v));
}

/** One tile per state rate in force today. */
function ByState({ current }: { current: LwfRateRow[] }) {
  return (
    <Card title="Labour Welfare Fund, by state">
      {current.length === 0 ? (
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No LWF rate is in force today.</p>
      ) : (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {current.map((r) => (
            <div key={r.id} className="min-w-0 rounded-lg px-3 py-2.5" style={{ backgroundColor: 'var(--bg-subtle)' }}>
              <div className="truncate text-xs" style={{ color: 'var(--text-muted)' }} title={`${r.state} · ${howOften(r)}`}>
                {r.state} · {howOften(r)}
              </div>
              <div className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                {amount(r, r.employeeRate)} + {amount(r, r.employerRate)}
              </div>
              <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                employee + employer · {r.rateType === 'PERCENT' ? '% of gross' : 'flat'}
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

export default function LwfRatesPage() {
  return (
    <SlabPage<LwfRateRow>
      title="LWF Rates"
      apiPath="/api/masters/lwf-rates"
      mastersGroup="statutory"
      fields={fields}
      columns={columns}
      itemLabel="LWF Rate"
      filterColumns={FILTER_COLUMNS}
      summary={(current) => <ByState current={current} />}
      tableTitle="History"
      side={() => (
        <PlainWords
          items={[
            'Each state has its own amount and deduction month.',
            'Monthly rates are cut every month; half-yearly and yearly ones only in their deduction month.',
            'Flat = a ₹ amount; % = a share of the month’s gross.',
          ]}
        />
      )}
    />
  );
}
