/**
 * OT Comparison tab of Reports > Attendance > OT Justification — the KUN
 * "Overall Comparison Data" sheet: department-wise attendance, OT hours and
 * manpower requirement vs availability, with the analysis block below it.
 * Data: GET /api/reports/attendance/ot-comparison (departments come from the
 * Department master; Required Manpower is each department's sanctioned
 * headcount).
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, DataTable, KPICard, KPIGrid, SectionCard, Spinner, useToast, type Column } from '@/components/ui';
import { downloadUrl } from '@/lib/downloadUrl';

interface CompRow {
  id: number;
  slNo: number;
  department: string;
  present: number; ood: number; co: number; cl: number; el: number; wo: number; lop: number; mp: number; paid: number;
  overallOtHrs: number; onrollOtHrs: number; contractOtHrs: number;
  mandaysWorked: number; availableManpower: number; requiredManpower: number;
  requiredMandaysPerMonth: number; totalMandaysRequired: number; shortageManpower: number; shortageMandays: number;
}

interface Analysis {
  workingDays: number;
  totalMandaysRequired: number;
  totalManpowerShortage: number;
  mandaysShortageFromManpower: number;
  otForManpowerShortage: number;
  mandaysLossCl: number; mandaysLossEl: number; mandaysLossLop: number; mandaysLoss: number;
  otForLeaveLoss: number;
  totalOtRequired: number;
  otDoneOnroll: number; otDoneContract: number; otDoneOverall: number;
  otSaved: number; otExceedOnroll: number;
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// Same colours as the attendance codes on the OT Justification tab.
const COL_COLOR: Partial<Record<keyof CompRow, string>> = {
  present: '#16a34a', ood: '#2563eb', co: '#0891b2', cl: '#ea580c', el: '#4f46e5', wo: '#64748b', lop: '#dc2626', mp: '#d97706',
};
const fmt = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 2 });

export default function OtComparisonTab({ year, month }: { year: number; month: number }) {
  const toast = useToast();
  const [rows, setRows] = useState<CompRow[]>([]);
  const [totals, setTotals] = useState<Omit<CompRow, 'id' | 'slNo' | 'department'> | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/attendance/ot-comparison?year=${year}&month=${month}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load OT comparison');
      setRows(j.rows ?? []);
      setTotals(j.totals ?? null);
      setAnalysis(j.analysis ?? null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load');
      setRows([]);
      setTotals(null);
      setAnalysis(null);
    } finally {
      setLoading(false);
    }
  }, [year, month, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const num = (key: keyof CompRow, label: string): Column<CompRow> => ({
    key: key as string,
    label,
    numeric: true,
    numericValue: (r) => r[key] as number,
    render: (r) => {
      const c = COL_COLOR[key];
      const v = r[key] as number;
      return c && v > 0 ? <span className="font-semibold" style={{ color: c }}>{fmt(v)}</span> : fmt(v);
    },
  });

  const columns = useMemo<Column<CompRow>[]>(() => [
    { key: 'slNo', label: 'Sl.No', numeric: true, numericValue: (r) => r.slNo },
    { key: 'department', label: 'Department', sortable: true },
    num('present', 'Present'), num('ood', 'OOD'), num('co', 'CO'), num('cl', 'CL'), num('el', 'EL'), num('wo', 'WO'), num('lop', 'LOP'), num('mp', 'Missing Punch'), num('paid', 'Paid'),
    num('overallOtHrs', 'Overall OT Hrs'), num('onrollOtHrs', 'Onroll OT Hrs'), num('contractOtHrs', 'Contract OT Hrs'),
    num('mandaysWorked', 'Mandays Worked'), num('availableManpower', 'Available Manpower'), num('requiredManpower', 'Required Manpower'),
    num('requiredMandaysPerMonth', 'Required Mandays / Month'), num('totalMandaysRequired', 'Total Mandays Required'),
    {
      ...num('shortageManpower', 'Shortage of Manpower'),
      render: (r) => <span style={{ color: r.shortageManpower > 0 ? 'var(--color-danger-text)' : undefined, fontWeight: r.shortageManpower > 0 ? 600 : undefined }}>{fmt(r.shortageManpower)}</span>,
    },
    {
      ...num('shortageMandays', 'Shortage of Mandays'),
      render: (r) => <span style={{ color: r.shortageMandays > 0 ? 'var(--color-danger-text)' : undefined, fontWeight: r.shortageMandays > 0 ? 600 : undefined }}>{fmt(r.shortageMandays)}</span>,
    },
  ], []);

  const grandTotal = totals && (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-1 border-t px-4 py-3 text-xs font-semibold" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
      <span>Grand Total</span>
      <span>Present {fmt(totals.present)}</span><span>OOD {fmt(totals.ood)}</span><span>CO {fmt(totals.co)}</span><span>CL {fmt(totals.cl)}</span>
      <span>EL {fmt(totals.el)}</span><span>WO {fmt(totals.wo)}</span><span>LOP {fmt(totals.lop)}</span><span>Missing punch {fmt(totals.mp)}</span><span>Paid {fmt(totals.paid)}</span>
      <span>OT {fmt(totals.overallOtHrs)} h (Onroll {fmt(totals.onrollOtHrs)} · Contract {fmt(totals.contractOtHrs)})</span>
      <span>Mandays worked {fmt(totals.mandaysWorked)}</span><span>Available {fmt(totals.availableManpower)}</span><span>Required {fmt(totals.requiredManpower)}</span>
      <span>Mandays required {fmt(totals.totalMandaysRequired)}</span><span>Shortage {fmt(totals.shortageManpower)} / {fmt(totals.shortageMandays)} mandays</span>
    </div>
  );

  const line = (label: string, value: number, strong = false) => (
    <div className="flex items-center justify-between gap-4 border-b py-2 text-sm last:border-b-0" style={{ borderColor: 'var(--border-main)' }}>
      <span style={{ color: strong ? 'var(--text-primary)' : 'var(--text-secondary)', fontWeight: strong ? 600 : 400 }}>{label}</span>
      <span className="tabular-nums" style={{ color: 'var(--text-primary)', fontWeight: strong ? 700 : 500 }}>{fmt(value)}</span>
    </div>
  );

  const monthLabel = `${MONTH_NAMES[month - 1]} ${year}`;

  return (
    <div className="space-y-6">
      {analysis && (
        <KPIGrid columns={4}>
          <KPICard label="Total Mandays Required" value={fmt(analysis.totalMandaysRequired)} tone="info" />
          <KPICard label="OT Hours Required" value={fmt(analysis.totalOtRequired)} tone="warning" />
          <KPICard label="OT Hours Done" value={fmt(analysis.otDoneOverall)} tone="accent" />
          <KPICard label="OT Hours Saved" value={fmt(analysis.otSaved)} tone={analysis.otSaved >= 0 ? 'success' : 'danger'} />
        </KPIGrid>
      )}

      <SectionCard
        title={`${monthLabel} — Overall Comparison Data`}
        description="Department-wise attendance, OT hours and manpower requirement vs availability. Departments come from the Department master; Required Manpower is each department's sanctioned headcount."
        actions={
          <Button variant="secondary" size="sm" onClick={() => downloadUrl(`/api/reports/attendance/ot-comparison?year=${year}&month=${month}&format=csv`)}>
            Export CSV
          </Button>
        }
        flush
      >
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : (
          <>
            <DataTable columns={columns} data={rows} emptyMessage="No departments found." />
            {grandTotal}
          </>
        )}
      </SectionCard>

      {analysis && !loading && (
        <div className="grid gap-6 lg:grid-cols-2">
          <SectionCard title="Analysis based on Manpower Requirement vs Available">
            {line(`Total Mandays required — ${monthLabel}`, analysis.totalMandaysRequired)}
            {line(`Total Manpower shortage — ${monthLabel}`, analysis.totalManpowerShortage)}
            {line(`Mandays shortage due to Manpower shortage (${analysis.totalManpowerShortage} × ${analysis.workingDays} days)`, analysis.mandaysShortageFromManpower)}
            {line('OT hours required due to Manpower shortage (Mandays shortage × 8 h)', analysis.otForManpowerShortage, true)}
          </SectionCard>

          <SectionCard title="Analysis based on Existing Available Manpower">
            {line('Mandays loss due to CL', analysis.mandaysLossCl)}
            {line('Mandays loss due to EL', analysis.mandaysLossEl)}
            {line('Mandays loss due to LOP', analysis.mandaysLossLop)}
            {line('Total Mandays loss due to CL, EL & LOP', analysis.mandaysLoss)}
            {line('OT hours required due to CL, EL & LOP (Mandays loss × 8 h)', analysis.otForLeaveLoss, true)}
          </SectionCard>

          <SectionCard title="OT required vs done">
            {line('Total OT hours required (Manpower shortage + CL, EL & LOP)', analysis.totalOtRequired, true)}
            {line(`Actual OT hours done — Onroll`, analysis.otDoneOnroll)}
            {line(`Actual OT hours done — Contract`, analysis.otDoneContract)}
            {line('Overall OT hours done (Onroll + Contract)', analysis.otDoneOverall)}
            {line('Overall OT hours saved', analysis.otSaved, true)}
          </SectionCard>

          <SectionCard title="Onroll OT vs leave loss">
            {line('OT hours required due to CL, EL & LOP', analysis.otForLeaveLoss)}
            {line('Actual OT hours done — Onroll', analysis.otDoneOnroll)}
            {line('OT hours exceeded (Onroll employees)', analysis.otExceedOnroll, true)}
          </SectionCard>
        </div>
      )}
    </div>
  );
}
