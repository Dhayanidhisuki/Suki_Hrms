'use client';

import { useState } from 'react';
import SlabPage from '@/components/SlabPage';
import type { Column, FieldDef } from '@/components/ui';
import { codeField } from '@/components/ui/codeField';
import { Card, StatTiles, PlainWords, TryIt, TryInput, CalcRow, inr } from '@/components/masters-ui/SideCards';

interface EsiRateRecord {
  id: number;
  code: string;
  employeeContributionRate: number;
  employerContributionRate: number;
  wageCeilingMonthly: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  isActive: boolean;
  /** Returned by the GET; not a form field — shown read-only, never sent. */
  components?: { salaryComponent?: { code: string; name: string } }[];
  [key: string]: unknown;
}

/** 'YYYY-MM-DD…' → '1 Jul 2019' (date-only, no time-zone shift). */
function fmtDay(v: unknown): string {
  const s = String(v ?? '').slice(0, 10);
  if (!s) return '—';
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

const pct = (v: unknown) => `${Number(v)}%`;

/** "Current ESI rate" card above the history table. */
function CurrentRate({ current, canEdit, changeFrom }: { current: EsiRateRecord[]; canEdit: boolean; changeFrom: (row: EsiRateRecord) => void }) {
  if (current.length === 0) {
    return (
      <Card title="Employees' State Insurance">
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No ESI rate is in force today.</p>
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
              Employees&apos; State Insurance
              <span className="rounded-full px-2 py-0.5 text-xs font-medium" style={{ backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success-text)' }}>
                Current · from {fmtDay(r.effectiveFrom)}
              </span>
            </span>
          }
          right={
            // Not when wage components are stored: the ESI save cannot send
            // them, so ending this row would drop them (same as Edit today).
            canEdit && current.length === 1 && !(r.components && r.components.length > 0) ? (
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
          <StatTiles
            items={[
              { label: 'Employee', value: pct(r.employeeContributionRate) },
              { label: 'Employer', value: pct(r.employerContributionRate) },
              { label: 'Covered up to gross', value: inr(Number(r.wageCeilingMonthly)), hint: 'a month' },
              { label: 'Code', value: r.code },
            ]}
          />
          {r.components && r.components.length > 0 && (
            <p className="mt-3 text-xs" style={{ color: 'var(--text-muted)' }}>
              ESI wage components (saved by the system, shown only):{' '}
              {r.components.map((c, i) => (
                <span
                  key={i}
                  className="mr-1 inline-block rounded px-1.5 py-0.5 text-[11px] font-medium"
                  style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}
                >
                  {c.salaryComponent?.code ?? '?'}
                </span>
              ))}
            </p>
          )}
        </Card>
      ))}
      {current.length > 1 && (
        <p className="text-xs" style={{ color: 'var(--color-warning-text)' }}>
          More than one ESI rate is in force today. Set an Effective To on the older one so only one applies.
        </p>
      )}
    </>
  );
}

/** Right-hand column: the current rate in words + an ESI calculator. */
function EsiSide({ rate }: { rate?: EsiRateRecord }) {
  const [gross, setGross] = useState('18000');
  if (!rate) return <PlainWords items={[]} />;
  const emp = Number(rate.employeeContributionRate);
  const empr = Number(rate.employerContributionRate);
  const ceiling = Number(rate.wageCeilingMonthly);
  const g = Math.max(0, Number(gross) || 0);
  const covered = g <= ceiling;
  return (
    <>
      <PlainWords
        items={[
          `For people with gross pay up to ${inr(ceiling)} a month.`,
          `${emp}% from the employee, ${empr}% from the company.`,
        ]}
      />
      <TryIt>
        <TryInput label="Gross pay for a month" prefix="₹" value={gross} onChange={setGross} />
        {covered ? (
          <div>
            <CalcRow label={`Employee ${emp}%`} value={inr(g * (emp / 100))} />
            <CalcRow label={`Employer ${empr}%`} value={inr(g * (empr / 100))} strong />
          </div>
        ) : (
          <CalcRow label="ESI" value={`None (above ${inr(ceiling)})`} />
        )}
      </TryIt>
    </>
  );
}

// Code is optional on Add — blank lets the server assign the next ESI-<n>
// (the same auto-code convention as PF Rates). Editable on Edit.
function buildFields(isEditing: boolean): FieldDef[] {
  return [
    isEditing
      ? { name: 'code', label: 'Code', type: 'text', required: true }
      : codeField(),
    { name: 'employeeContributionRate', label: 'Employee Rate %', type: 'number', required: true, step: '0.01', min: 0, max: 100, span: 'half' },
    { name: 'employerContributionRate', label: 'Employer Rate %', type: 'number', required: true, step: '0.01', min: 0, max: 100, span: 'half' },
    { name: 'wageCeilingMonthly', label: 'Wage Ceiling (Monthly)', type: 'number', required: true, step: '0.01', min: 0 },
    { name: 'effectiveFrom', label: 'Effective From', type: 'date', required: true, span: 'half' },
    { name: 'effectiveTo', label: 'Effective To', type: 'date', helpText: 'Leave blank for currently active', span: 'half' },
    { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
  ];
}

const columns: Column<EsiRateRecord>[] = [
  { key: 'code', label: 'Code', sortable: true, className: 'font-medium' },
  { key: 'employeeContributionRate', label: 'Emp Rate %', render: (row) => `${row.employeeContributionRate}%` },
  { key: 'employerContributionRate', label: 'Empr Rate %', render: (row) => `${row.employerContributionRate}%` },
  { key: 'wageCeilingMonthly', label: 'Wage Ceiling' },
];

export default function EsiRatesPage() {
  return (
    <SlabPage<EsiRateRecord>
      title="ESI Rates"
      apiPath="/api/masters/esi-rates"
      mastersGroup="statutory"
      itemLabel="ESI Rate"
      fields={buildFields}
      columns={columns}
      summary={(current, { canEdit, changeFrom }) => <CurrentRate current={current} canEdit={canEdit} changeFrom={changeFrom} />}
      tableTitle="History"
      side={(current) => <EsiSide rate={current[0]} />}
      deleteDialog={{
        title: 'Deactivate ESI Rate',
        message: 'Are you sure you want to deactivate this ESI rate? This will set it as inactive.',
        confirmLabel: 'Deactivate',
      }}
    />
  );
}
