'use client';

/**
 * Income Tax › Overview (Masters redesign 2026-11-28). Read-only: the regime
 * settings (GET /api/masters/tds-regime-config) and the TDS slabs in force
 * today (GET /api/masters/tds-slabs), with a calculator that follows the same
 * steps as src/lib/tdsCalculation.ts. Nothing here saves; "Edit" goes to the
 * existing pages.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useToast } from '@/components/ui';
import { getSlabStatus, type SlabRecord } from '@/components/SlabPage';
import { WithSide, Card, StatTiles, Bands, TryIt, TryInput, CalcRow, inr } from '@/components/masters-ui/SideCards';

type TdsSlab = SlabRecord & { minSalary: number | string; maxSalary: number | string | null; ratePercent: number | string };
type RegimeConfig = {
  defaultRegime?: string;
  financialYearStart?: number | string;
  cessRate?: number | string;
  surchargeThreshold?: number | string;
  surchargeRate?: number | string;
  rebateUptoIncome?: number | string;
  rebateAmount?: number | string;
  standardDeduction?: number | string;
  isActive?: boolean;
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** ₹ in lakhs for the band labels: 300000 → "3 L". */
const lakh = (n: number) => `${Math.round((n / 100000) * 100) / 100} L`;

function EditLink({ href }: { href: string }) {
  return (
    <Link href={href} className="rounded-lg border px-3 py-1.5 text-xs font-medium hover:opacity-80" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
      Edit
    </Link>
  );
}

export default function TdsOverviewPage() {
  const toast = useToast();
  const [config, setConfig] = useState<RegimeConfig | null>(null);
  const [slabs, setSlabs] = useState<TdsSlab[]>([]);
  const [loading, setLoading] = useState(true);
  const [income, setIncome] = useState('900000');

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [rc, rs] = await Promise.all([fetch('/api/masters/tds-regime-config'), fetch('/api/masters/tds-slabs?page=1&limit=500')]);
      if (!rc.ok || !rs.ok) throw new Error('Failed to fetch');
      setConfig(await rc.json());
      const js = await rs.json();
      setSlabs(js.data ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { fetchData(); }, [fetchData]);

  // Payroll uses active slabs with no end date, lowest first.
  const current = useMemo(
    () => slabs.filter((s) => getSlabStatus(s) === 'current').sort((a, b) => Number(a.minSalary) - Number(b.minSalary)),
    [slabs],
  );

  // Same defaults as the engine when a value is missing.
  const c = {
    cessRate: Number(config?.cessRate ?? 4),
    surchargeThreshold: Number(config?.surchargeThreshold ?? 5000000),
    surchargeRate: Number(config?.surchargeRate ?? 10),
    rebateUptoIncome: Number(config?.rebateUptoIncome ?? 500000),
    rebateAmount: Number(config?.rebateAmount ?? 12500),
    standardDeduction: Number(config?.standardDeduction ?? 50000),
  };

  // Calculator — the steps of tdsCalculation.ts: slab widths taken in order,
  // then 87A rebate, surcharge, cess.
  const taxable = Math.max(0, Number(income) || 0);
  let baseTax = 0;
  let remaining = taxable;
  for (const s of current) {
    if (remaining <= 0) break;
    const min = Number(s.minSalary);
    const max = s.maxSalary != null ? Number(s.maxSalary) : Infinity;
    const width = Math.min(remaining, max - min);
    if (width <= 0) continue;
    baseTax += width * (Number(s.ratePercent) / 100);
    remaining -= width;
  }
  const rebate = taxable <= c.rebateUptoIncome ? Math.min(baseTax, c.rebateAmount) : 0;
  const afterRebate = Math.max(0, baseTax - rebate);
  const surcharge = taxable > c.surchargeThreshold ? afterRebate * (c.surchargeRate / 100) : 0;
  const cess = (afterRebate + surcharge) * (c.cessRate / 100);
  const yearly = afterRebate + surcharge + cess;

  const widths = current.filter((s) => s.maxSalary != null).map((s) => Number(s.maxSalary) - Number(s.minSalary));
  const openWidth = widths.length ? widths.reduce((a, b) => a + b, 0) / widths.length : 1;
  const fyMonth = MONTHS[Number(config?.financialYearStart ?? 4) - 1] ?? String(config?.financialYearStart ?? '—');

  const side = (
    <TryIt note="Example only — nothing is saved. Uses the slabs and settings on this page. Payroll first takes off the standard deduction (and declarations in the old regime) to get taxable income.">
      <TryInput label="Yearly taxable income" prefix="₹" value={income} onChange={setIncome} />
      <div>
        <CalcRow label="Tax on slabs" value={inr(baseTax)} />
        <CalcRow label="87A rebate" value={`−${inr(rebate)}`} />
        {surcharge > 0 && <CalcRow label={`Surcharge ${c.surchargeRate}%`} value={inr(surcharge)} />}
        <CalcRow label={`Cess ${c.cessRate}%`} value={inr(cess)} />
        <CalcRow label="Yearly tax" value={inr(yearly)} strong />
        <CalcRow label="TDS a month" value={inr(yearly / 12)} />
      </div>
    </TryIt>
  );

  return (
    <div className="space-y-4">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold" style={{ color: 'var(--text-primary)' }}>Income Tax (TDS)</h1>
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>The regime settings and the slabs together, with a calculator to check them.</p>
      </div>

      <WithSide side={side}>
        <Card
          title={
            <span className="flex flex-wrap items-center gap-2">
              Regime settings
              {config?.isActive === false && (
                <span className="rounded-full px-2 py-0.5 text-xs font-medium" style={{ backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger-text)' }}>Marked inactive</span>
              )}
            </span>
          }
          right={<EditLink href="/masters/tds-regime-config" />}
        >
          {loading && !config ? (
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Loading…</p>
          ) : (
            <StatTiles
              items={[
                { label: 'Default regime', value: config?.defaultRegime === 'OLD' ? 'Old' : 'New' },
                { label: 'Financial year starts', value: fyMonth },
                { label: 'Cess', value: `${c.cessRate}%` },
                { label: 'Standard deduction', value: inr(c.standardDeduction) },
                { label: 'Surcharge above', value: inr(c.surchargeThreshold), hint: 'yearly income' },
                { label: 'Surcharge', value: `${c.surchargeRate}%` },
                { label: '87A rebate up to income', value: inr(c.rebateUptoIncome) },
                { label: '87A rebate amount', value: inr(c.rebateAmount) },
              ]}
            />
          )}
        </Card>

        <Card title="Current slabs (yearly taxable income)" right={<EditLink href="/masters/tds-slabs" />}>
          {current.length === 0 ? (
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>{loading ? 'Loading…' : 'No TDS slab is in force today.'}</p>
          ) : (
            <>
              <Bands
                bands={current.map((s) => ({
                  label: `${s.maxSalary == null ? `${lakh(Number(s.minSalary))} +` : `${lakh(Number(s.minSalary))}–${lakh(Number(s.maxSalary))}`} · ${Number(s.ratePercent)}%`,
                  weight: (s.maxSalary == null ? openWidth : Number(s.maxSalary) - Number(s.minSalary)) / 100000,
                }))}
              />
              <ul className="mt-3 space-y-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
                {current.map((s) => (
                  <li key={s.id} className="flex flex-wrap justify-between gap-2">
                    <span>
                      <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{s.code}</span>{' '}
                      {s.maxSalary == null ? `above ${inr(Number(s.minSalary))}` : `${inr(Number(s.minSalary))} – ${inr(Number(s.maxSalary))}`}
                    </span>
                    <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{Number(s.ratePercent)}%</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                Payroll takes the slabs in this order and uses each one’s width (Max − Min) of the income.
              </p>
            </>
          )}
        </Card>
      </WithSide>
    </div>
  );
}
