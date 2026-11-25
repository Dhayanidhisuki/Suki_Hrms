'use client';

import { SearchableSelect } from '@/components/ui';

export interface PlannedMonth {
  year: number;
  month: number;
}

const NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const plannedMonthLabel = (p: PlannedMonth) => `${NAMES[p.month - 1]} ${p.year}`;
const keyOf = (p: PlannedMonth) => `${p.year}-${p.month}`;

/** Last month (its payroll may still be open) and the next 17. */
function choices(selected: PlannedMonth | null): PlannedMonth[] {
  const now = new Date();
  const list = Array.from({ length: 18 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - 1 + i, 1);
    return { year: d.getFullYear(), month: d.getMonth() + 1 };
  });
  return selected && !list.some((p) => keyOf(p) === keyOf(selected)) ? [selected, ...list] : list;
}

/** The payroll month an arrear is to be paid in; "Decide later" = null. */
export function PlannedMonthSelect({ value, onChange }: { value: PlannedMonth | null; onChange: (p: PlannedMonth | null) => void }) {
  return (
    <SearchableSelect
      value={value ? keyOf(value) : ''}
      options={choices(value).map((p) => ({ value: keyOf(p), label: plannedMonthLabel(p) }))}
      onChange={(v) => {
        const [year, month] = String(v).split('-').map(Number);
        onChange(year && month ? { year, month } : null);
      }}
      placeholder="Decide later"
    />
  );
}
