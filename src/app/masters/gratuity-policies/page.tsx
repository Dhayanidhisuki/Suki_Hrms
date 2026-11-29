'use client';

import { useState } from 'react';
import SlabPage from '@/components/SlabPage';
import type { Column, FieldDef } from '@/components/ui';
import { codeField } from '@/components/ui/codeField';
import { Card, StatTiles, PlainWords, TryIt, TryInput, CalcRow, inr } from '@/components/masters-ui/SideCards';

const baseFields: FieldDef[] = [
  { name: 'policyName', label: 'Policy Name', type: 'text', required: true, placeholder: 'e.g. Standard Gratuity Policy' },
  { name: 'multiplierNumerator', label: 'Multiplier Numerator', type: 'number', required: true, step: '0.01', min: 0, defaultValue: 15, helpText: 'e.g. 15 in the 15/26 formula' },
  { name: 'multiplierDenominator', label: 'Multiplier Denominator', type: 'number', required: true, step: '0.01', min: 0, defaultValue: 26, helpText: 'e.g. 26 in the 15/26 formula' },
  { name: 'minEligibleServiceYears', label: 'Min Eligible Service (Years)', type: 'number', required: true, step: '0.01', min: 0, defaultValue: 5 },
  { name: 'maxGratuityCeiling', label: 'Max Gratuity Ceiling', type: 'number', required: true, step: '0.01', min: 0, helpText: 'Statutory/company cap on payable gratuity' },
  { name: 'effectiveFrom', label: 'Effective From', type: 'date', required: true },
  { name: 'effectiveTo', label: 'Effective To', type: 'date', helpText: 'Leave blank for currently active' },
  { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
];

// Code is optional on Add (blank → the server assigns GRT001, GRT002…), shown read-only on Edit.
const fields = (isEditing: boolean): FieldDef[] => [
  isEditing ? { name: 'code', label: 'Code', type: 'text', disabled: true, helpText: 'Generated automatically' } : codeField(),
  ...baseFields,
];

interface GratuityPolicyRow {
  id: number;
  code: string;
  policyName: string;
  multiplierNumerator: number;
  multiplierDenominator: number;
  minEligibleServiceYears: number;
  maxGratuityCeiling: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  isActive: boolean;
  [key: string]: unknown;
}

const columns: Column<GratuityPolicyRow>[] = [
  { key: 'code', label: 'Code', sortable: true, className: 'font-medium' },
  { key: 'policyName', label: 'Policy Name' },
  { key: 'multiplierNumerator', label: 'Numerator' },
  { key: 'multiplierDenominator', label: 'Denominator' },
  { key: 'minEligibleServiceYears', label: 'Min Service (Yrs)' },
  { key: 'maxGratuityCeiling', label: 'Ceiling' },
];

/** 'YYYY-MM-DD…' → '1 Apr 2024' (date-only, no time-zone shift). */
function fmtDay(v: unknown): string {
  const s = String(v ?? '').slice(0, 10);
  if (!s) return '—';
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** The policy in force today: its formula and limits (read-only). */
function CurrentPolicy({ current, canEdit, changeFrom }: { current: GratuityPolicyRow[]; canEdit: boolean; changeFrom: (row: GratuityPolicyRow) => void }) {
  if (current.length === 0) {
    return (
      <Card title="Gratuity">
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No gratuity policy is in force today.</p>
      </Card>
    );
  }
  return (
    <>
      {current.map((r) => (
        <Card
          key={r.id}
          title={
            <span className="flex flex-wrap items-center gap-2">
              {r.policyName}
              <span className="rounded px-1.5 py-0.5 text-[11px] font-medium" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}>{r.code}</span>
              <span className="rounded-full px-2 py-0.5 text-xs font-medium" style={{ backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success-text)' }}>
                Current · from {fmtDay(r.effectiveFrom)}
              </span>
            </span>
          }
          right={
            canEdit && current.length === 1 ? (
              <button
                type="button"
                onClick={() => changeFrom(r)}
                className="rounded-lg border px-3 py-1.5 text-xs font-medium hover:opacity-80"
                style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
              >
                Change from a date
              </button>
            ) : undefined
          }
        >
          <div className="mb-3 rounded-lg px-3 py-2.5 text-sm font-medium" style={{ backgroundColor: 'var(--primary-light)', color: 'var(--text-primary)' }}>
            Last basic × {Number(r.multiplierNumerator)} ÷ {Number(r.multiplierDenominator)} × years of service
          </div>
          <StatTiles
            items={[
              { label: 'Paid only after', value: `${Number(r.minEligibleServiceYears)} years`, hint: 'of service' },
              { label: 'Most it can be', value: inr(Number(r.maxGratuityCeiling)) },
            ]}
          />
        </Card>
      ))}
    </>
  );
}

/** Right-hand column: a gratuity calculator using today's policy. */
function GratuitySide({ policy }: { policy?: GratuityPolicyRow }) {
  const [basic, setBasic] = useState('20000');
  const [years, setYears] = useState('7');
  if (!policy) return <PlainWords items={[]} />;
  const num = Number(policy.multiplierNumerator);
  const den = Number(policy.multiplierDenominator);
  const minYears = Number(policy.minEligibleServiceYears);
  const ceiling = Number(policy.maxGratuityCeiling);
  const b = Math.max(0, Number(basic) || 0);
  const y = Math.max(0, Number(years) || 0);
  const raw = den > 0 ? (b * num * y) / den : 0;
  const capped = raw > ceiling;
  return (
    <>
      <PlainWords
        items={[
          `${num} days' basic (on a ${den}-day month) for each year worked.`,
          `Only after ${minYears} years of service.`,
          `Never more than ${inr(ceiling)}.`,
        ]}
      />
      <TryIt note="Example only — nothing is saved. At exit, more than 6 months of a part year counts as a full year.">
        <TryInput label="Last basic (a month)" prefix="₹" value={basic} onChange={setBasic} />
        <TryInput label="Years of service" value={years} onChange={setYears} suffix="years" />
        {y < minYears ? (
          <CalcRow label="Gratuity" value={`Not eligible (under ${minYears} years)`} />
        ) : (
          <div>
            <CalcRow label={`${inr(b)} × ${num} ÷ ${den} × ${y}`} value={inr(raw)} />
            {capped && <CalcRow label="Capped at" value={inr(ceiling)} />}
            <CalcRow label="Gratuity" value={inr(Math.min(raw, ceiling))} strong />
          </div>
        )}
      </TryIt>
    </>
  );
}

export default function GratuityPoliciesPage() {
  return (
    <SlabPage<GratuityPolicyRow>
      title="Gratuity Policies"
      apiPath="/api/masters/gratuity-policies"
      mastersGroup="statutory"
      fields={fields}
      columns={columns}
      itemLabel="Gratuity Policy"
      summary={(current, { canEdit, changeFrom }) => <CurrentPolicy current={current} canEdit={canEdit} changeFrom={changeFrom} />}
      tableTitle="All policies"
      side={(current) => <GratuitySide policy={current[0]} />}
    />
  );
}
