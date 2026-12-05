'use client';

import SlabPage from '@/components/SlabPage';
import type { Column, FieldDef } from '@/components/ui';
import { codeField } from '@/components/ui/codeField';
import { Card, StatTiles, PlainWords, SideCard, inr } from '@/components/masters-ui/SideCards';
import { PageHeader } from '@/components/ui';
import AttendanceBonusSection from '@/components/bonus/AttendanceBonusSection';
import BonusViewerButton from '@/components/bonus/BonusViewer';

// Code is optional on Add — blank lets the server assign the next BONUS-<n>
// (the same auto-code convention as PF Rates and ESI Rates). Editable on Edit.
function buildFields(isEditing: boolean): FieldDef[] {
  return [
  isEditing
    ? { name: 'code', label: 'Code', type: 'text', required: true }
    : codeField(),
  {
    name: 'calculationType',
    label: 'Calculation Type',
    type: 'select',
    required: true,
    options: [
      { label: 'Basic Projection (min(Basic, ceiling) × 12 × rate%)', value: 'BASIC_PROJECTION' },
      { label: 'Actual Net Pay (sum of real monthly net pay × rate%)', value: 'ACTUAL_NET_PAY' },
    ],
    helpText: 'Which formula bonusCalculation.ts uses for this company',
  },
  { name: 'ratePercent', label: 'Rate %', type: 'number', required: true, step: '0.01', min: 8.33, max: 100, helpText: 'Cannot be below the statutory minimum, 8.33%' },
  // Statutory constants under the Payment of Bonus Act — no longer asked.
  // Min/Max Rate % are `compute`d (not a fixed defaultValue) so they always
  // straddle whatever Rate % is actually typed — the server rejects a
  // Rate % outside [Min, Max], and a fixed 8.33/20 default would otherwise
  // silently reject Editing an existing row (whose stored Min/Max predate
  // this change) the moment its Rate % changed to anything the old stored
  // Min/Max didn't already cover.
  { name: 'minRatePercent', label: 'Min Rate %', type: 'number', required: true, hidden: true, compute: (v) => Math.min(8.33, Number(v.ratePercent) || 8.33) },
  { name: 'maxRatePercent', label: 'Max Rate %', type: 'number', required: true, hidden: true, compute: (v) => Math.max(20, Number(v.ratePercent) || 20) },
  { name: 'wageEligibilityCeiling', label: 'Wage Eligibility Ceiling', type: 'number', required: true, defaultValue: 21000, hidden: true },
  { name: 'calculationWageCeiling', label: 'Calculation Wage Ceiling', type: 'number', required: true, defaultValue: 7000, hidden: true },
  { name: 'minWorkingDays', label: 'Min Working Days', type: 'number', required: true, min: 0, defaultValue: 30 },
  { name: 'effectiveFrom', label: 'Effective From', type: 'date', required: true },
  { name: 'effectiveTo', label: 'Effective To', type: 'date', helpText: 'Leave blank for currently active' },
  { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
  ];
}

interface BonusRateRow {
  id: number;
  code: string;
  calculationType: string;
  ratePercent: number;
  minRatePercent: number;
  maxRatePercent: number;
  wageEligibilityCeiling: number;
  calculationWageCeiling: number;
  minWorkingDays: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  isActive: boolean;
  [key: string]: unknown;
}

const columns: Column<BonusRateRow>[] = [
  { key: 'code', label: 'Code', sortable: true, className: 'font-medium' },
  { key: 'calculationType', label: 'Type', render: (row) => (row.calculationType === 'ACTUAL_NET_PAY' ? 'Actual Net Pay' : 'Basic Projection') },
  { key: 'ratePercent', label: 'Rate %', render: (row) => `${row.ratePercent}%` },
  { key: 'minRatePercent', label: 'Min %', render: (row) => `${row.minRatePercent}%` },
];

async function toggleActive(row: BonusRateRow) {
  await fetch(`/api/masters/bonus-rates/${row.id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      code: row.code,
      calculationType: row.calculationType,
      ratePercent: row.ratePercent,
      minRatePercent: row.minRatePercent,
      maxRatePercent: row.maxRatePercent,
      wageEligibilityCeiling: row.wageEligibilityCeiling,
      calculationWageCeiling: row.calculationWageCeiling,
      minWorkingDays: row.minWorkingDays,
      effectiveFrom: row.effectiveFrom,
      effectiveTo: row.effectiveTo,
      isActive: !row.isActive,
    }),
  });
}

const EyeIcon = ({ open }: { open: boolean }) =>
  open ? (
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  ) : (
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a18.7 18.7 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  );

const typeLabel = (t: string) => (t === 'ACTUAL_NET_PAY' ? 'Actual net pay' : 'Basic projection');

/** 2026-04-01… → 1 Apr 2026 (date-only, no time-zone shift). */
function niceDate(v: string | null | undefined): string {
  if (!v) return '';
  const [y, m, d] = String(v).slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Look only (Masters redesign 2026-11-28): the rate in force today, above the history table. */
function CurrentRate({ current, canEdit, changeFrom }: { current: BonusRateRow[]; canEdit: boolean; changeFrom: (row: BonusRateRow) => void }) {
  const row = current[0];
  return (
    <Card
      title="Current bonus rate"
      right={
        <>
          {row && (
            <span className="rounded-full px-2.5 py-0.5 text-xs font-medium" style={{ backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success-text)' }}>
              Current · from {niceDate(row.effectiveFrom)}
            </span>
          )}
          {canEdit && current.length === 1 && (
            <button
              type="button"
              onClick={() => changeFrom(row)}
              className="rounded-lg border px-3 py-1.5 text-xs font-medium transition hover:opacity-80"
              style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
            >
              Change from a date
            </button>
          )}
        </>
      }
    >
      {!row ? (
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No bonus rate is in force today. Add one, or check the dates in History.</p>
      ) : (
        <div className="space-y-3">
          {current.length > 1 && (
            <p className="text-xs" style={{ color: 'var(--color-warning)' }}>
              {current.length} rates are in force today; showing {row.code}. Check the dates in History.
            </p>
          )}
          <StatTiles
            items={[
              { label: 'Rate', value: `${Number(row.ratePercent)}%` },
              { label: 'Worked out on', value: typeLabel(row.calculationType) },
              { label: 'Min working days', value: Number(row.minWorkingDays) },
              { label: 'Code', value: row.code },
            ]}
          />
          <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border-main)' }}>
            <div className="mb-2 flex flex-wrap items-baseline gap-2">
              <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Statutory limits</span>
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>set automatically</span>
            </div>
            <StatTiles
              items={[
                { label: 'Min %', value: Number(row.minRatePercent) },
                { label: 'Max %', value: Number(row.maxRatePercent) },
                { label: 'Eligible up to wage', value: inr(Number(row.wageEligibilityCeiling)) },
                { label: 'Calculated on wage up to', value: inr(Number(row.calculationWageCeiling)) },
              ]}
            />
          </div>
        </div>
      )}
    </Card>
  );
}

function sideFor(current: BonusRateRow[]) {
  const row = current[0];
  return (
    <>
      <PlainWords
        items={
          row
            ? [
                row.calculationType === 'ACTUAL_NET_PAY'
                  ? `Bonus = the year's real monthly net pay added up × ${Number(row.ratePercent)}%.`
                  : `Bonus = smaller of Basic or ${inr(Number(row.calculationWageCeiling))} × 12 × ${Number(row.ratePercent)}%.`,
                `Only for people earning up to ${inr(Number(row.wageEligibilityCeiling))} and working at least ${Number(row.minWorkingDays)} days.`,
                'The rate cannot go below the statutory 8.33%.',
              ]
            : []
        }
      />
      <SideCard title="Change from a date">
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          Opens the same form for the new rate. On save, the current rate gets an end date the day before the new one starts. No more editing old rows by hand.
        </p>
      </SideCard>
    </>
  );
}

/**
 * Bonus (2026-12-04): the annual bonus rates and the monthly attendance bonus
 * on one page, with Pluto's "Preview how it works" viewer for both.
 */
export default function BonusRatesPage() {
  return (
    <div className="space-y-10">
      <PageHeader
        eyebrow="Masters · Payroll"
        title="Bonus"
        description="The yearly bonus under the Payment of Bonus Act, and the monthly bonus for a clean attendance month."
        actions={<BonusViewerButton />}
      />
      <section id="annual" className="scroll-mt-24">
        <AnnualBonusRates />
      </section>
      <section id="attendance" className="scroll-mt-24 border-t pt-8" style={{ borderColor: 'var(--border-main)' }}>
        <AttendanceBonusSection />
      </section>
    </div>
  );
}

function AnnualBonusRates() {
  return (
    <SlabPage<BonusRateRow>
      title="Annual bonus"
      alignedHeader
      apiPath="/api/masters/bonus-rates"
      mastersGroup="statutory"
      fields={buildFields}
      columns={columns}
      itemLabel="Bonus Rate"
      summary={(current, { canEdit, changeFrom }) => <CurrentRate current={current} canEdit={canEdit} changeFrom={changeFrom} />}
      side={(current) => sideFor(current)}
      tableTitle="History"
      renderRowActions={(row, refetch) => (
        <button
          type="button"
          onClick={async () => {
            await toggleActive(row);
            refetch();
          }}
          title={row.isActive ? 'Deactivate' : 'Activate'}
          className="hover:opacity-70"
          style={{ color: row.isActive ? 'var(--primary)' : 'var(--text-muted)' }}
        >
          <EyeIcon open={row.isActive} />
        </button>
      )}
      deleteDialog={{
        title: 'Delete Bonus Rate',
        message: 'This permanently deletes the bonus rate — it will no longer apply to any employee, active or inactive. This cannot be undone.',
        confirmLabel: 'Delete',
      }}
    />
  );
}
