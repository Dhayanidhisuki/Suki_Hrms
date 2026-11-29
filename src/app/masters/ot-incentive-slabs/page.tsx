'use client';

import SlabPage from '@/components/SlabPage';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import type { Column, FieldDef } from '@/components/ui';
import { codeField } from '@/components/ui/codeField';
import { Bands, Card, PlainWords, inr } from '@/components/masters-ui/SideCards';

const baseFields: FieldDef[] = [
  { name: 'name', label: 'Slab Name', type: 'text', required: true, placeholder: 'e.g. 0-25 hours' },
  { name: 'minOtHours', label: 'Min OT Hours', type: 'number', required: true, step: '0.01', min: 0, helpText: 'Lower bound (inclusive)' },
  { name: 'maxOtHours', label: 'Max OT Hours', type: 'number', step: '0.01', min: 0, helpText: 'Upper bound (exclusive, blank = no upper limit)' },
  { name: 'flatBonusAmount', label: 'Flat Bonus Amount', type: 'number', step: '0.01', min: 0, placeholder: 'e.g. 500', helpText: 'A fixed monthly bonus for reaching this OT-hours band. If set, this is paid instead of the multiplier below.' },
  { name: 'incentiveMultiplier', label: 'Incentive Multiplier', type: 'number', required: true, step: '0.01', min: 0.01, defaultValue: 1, helpText: 'Multiplier on OT amount for hours in this slab (e.g. 1.25 = 25% extra). Ignored when a flat bonus amount is set above.' },
  { name: 'effectiveFrom', label: 'Effective From', type: 'date', required: true },
  { name: 'effectiveTo', label: 'Effective To', type: 'date', helpText: 'Leave blank for currently active' },
  { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
];

// Code is optional on Add (blank → the server assigns OTS001, OTS002…), shown read-only on Edit.
const fields = (isEditing: boolean): FieldDef[] => [
  isEditing ? { name: 'code', label: 'Code', type: 'text', disabled: true, helpText: 'Generated automatically' } : codeField(),
  ...baseFields,
];

interface OTIncentiveSlabRow {
  id: number;
  code: string;
  name: string;
  minOtHours: number;
  maxOtHours: number | null;
  incentiveMultiplier: number;
  flatBonusAmount: number | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  isActive: boolean;
  [key: string]: unknown;
}

const columns: Column<OTIncentiveSlabRow>[] = [
  { key: 'code', label: 'Code', sortable: true, className: 'font-medium' },
  { key: 'name', label: 'Name' },
  { key: 'minOtHours', label: 'Min Hours' },
  { key: 'maxOtHours', label: 'Max Hours' },
  { key: 'flatBonusAmount', label: 'Flat Bonus', render: (row) => (row.flatBonusAmount != null ? `₹${row.flatBonusAmount}` : '—') },
  { key: 'incentiveMultiplier', label: 'Multiplier' },
];

// ─── Masters redesign 2026-11-28: today's slabs drawn as bands + plain words (display only) ───

const h = (v: number) => Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const hasBonus = (r: OTIncentiveSlabRow) => r.flatBonusAmount != null && Number(r.flatBonusAmount) > 0;
const pays = (r: OTIncentiveSlabRow) => (hasBonus(r) ? `${inr(Number(r.flatBonusAmount))} flat` : `${h(r.incentiveMultiplier)}×`);
const byMin = (rows: OTIncentiveSlabRow[]) => [...rows].sort((a, b) => Number(a.minOtHours) - Number(b.minOtHours));
const range = (r: OTIncentiveSlabRow) => (r.maxOtHours != null ? `${h(r.minOtHours)}–${h(r.maxOtHours)} h` : `${h(r.minOtHours)} h +`);
const fmtDate = (d: string) => new Date(`${String(d).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

function CurrentSlabs({ current }: { current: OTIncentiveSlabRow[] }) {
  const rows = byMin(current);
  const spans = rows.filter((r) => r.maxOtHours != null).map((r) => Number(r.maxOtHours) - Number(r.minOtHours));
  const openWeight = spans.length ? Math.max(...spans) * 0.75 : 10;
  const from = rows.map((r) => String(r.effectiveFrom).slice(0, 10)).sort()[0];
  return (
    <Card
      title="Current slabs"
      right={
        from ? (
          <span className="rounded-full px-2.5 py-0.5 text-xs font-medium" style={{ backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success-text)' }}>
            In force · from {fmtDate(from)}
          </span>
        ) : undefined
      }
    >
      {rows.length === 0 ? (
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No slab is in force today.</p>
      ) : (
        <Bands bands={rows.map((r) => ({ label: `${range(r)} · ${pays(r)}`, weight: r.maxOtHours != null ? Number(r.maxOtHours) - Number(r.minOtHours) : openWeight }))} />
      )}
      <p className="mt-2 text-xs" style={{ color: 'var(--text-muted)' }}>
        A month&apos;s OT hours decide the slab. A flat bonus, when set, is paid instead of the multiplier.
      </p>
    </Card>
  );
}

function slabWords(current: OTIncentiveSlabRow[]): string[] {
  return byMin(current).map((r) => {
    const band = r.maxOtHours != null ? `${h(r.minOtHours)} to under ${h(r.maxOtHours)} OT hours a month` : `${h(r.minOtHours)} OT hours or more a month`;
    const what = hasBonus(r) ? `${inr(Number(r.flatBonusAmount))} flat bonus` : Number(r.incentiveMultiplier) === 1 ? 'normal OT pay (1×)' : `${h(r.incentiveMultiplier)} × OT pay`;
    return `${band}: ${what}.`;
  });
}

export default function OTIncentiveSlabsPage() {
  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Workforce" />
      <SlabPage<OTIncentiveSlabRow>
        title="OT Incentive Slabs"
        apiPath="/api/masters/ot-incentive-slabs"
        mastersGroup="definition"
        fields={fields}
        columns={columns}
        itemLabel="OT Incentive Slab"
        summary={(current) => <CurrentSlabs current={current} />}
        side={(current) => <PlainWords items={current.length ? slabWords(current) : ['No slab is in force today.']} />}
        tableTitle="All slabs"
      />
    </div>
  );
}
