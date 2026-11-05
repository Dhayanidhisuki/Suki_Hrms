/**
 * Employee dossier — the KUN "Employee Summary" per-employee workbook as an
 * on-screen report: information, classification changes, yearly/monthly
 * salary detail, theoretical (full-pay) salary, statutory totals and leave
 * summary. Export Excel produces the multi-sheet workbook in the same layout.
 */

'use client';

import { useState, useCallback } from 'react';
import { Button, PreviewButton, SearchableSelect, SectionCard, useToast } from '@/components/ui';
import Icon from '@/components/layout/NavIcons';
import { downloadUrl } from '@/lib/downloadUrl';
import { inr } from '@/lib/payrollSummaryTypes';
import { usePersistedState } from '@/hooks/usePersistedState';

export interface DossierEmployeeOption { id: number; label: string }

type StatCols = { pf: number; esi: number; pt: number; tds: number; lwf: number; lom: number; healthInsurance: number; lic: number };
type MonthAgg = {
  payDays: number; presentDays: number; earnings: number[]; gross: number;
  statutory: StatCols; otherDeductions: number[]; dedTotal: number; net: number;
  pms: { fixed: number; earned: number; pct: number | null; net: number };
  ot: { amount: number; incentive: number }; fixedGross: number;
};
type MonthRow = MonthAgg & { monthLabel: string; fy: string };
type TheoRow = { monthLabel: string; fy: string; payDays: number; earnings: number[]; gross: number; deductions: number[]; dedTotal: number; net: number };

interface Dossier {
  info: [string, string | null][];
  classificationChanges: { effectiveDate: string; classification: string; previous: string | null; changed: string | null }[];
  salaryHeads: string[];
  deductionHeads: string[];
  yearly: { fys: string[]; heads: { label: string; byFy: number[]; total: number }[] };
  monthly: { fys: { fy: string; rows: MonthRow[]; subTotal: MonthAgg }[]; grandTotal: MonthAgg };
  theoretical: { fys: { fy: string; rows: TheoRow[]; subTotal: { payDays: number; earnings: number[]; gross: number; deductions: number[]; dedTotal: number; net: number } }[] };
  statutory: { fy: string; employee: { pf: number; esi: number; pt: number; tds: number }; employer: { pf: number; esi: number }; pfSplit: { epf: number; eps: number } }[];
  leaveSummary: { year: number; leave: string; opening: number; allotted: number; availed: number; encashed: number; lapsed: number; adjusted: number; closing: number }[];
  revisionCount: number;
}

const th = 'px-2 py-1.5 text-left text-[11px] font-semibold whitespace-nowrap';
const thN = 'px-2 py-1.5 text-right text-[11px] font-semibold whitespace-nowrap';
const td = 'px-2 py-1.5 text-xs whitespace-nowrap';
const tdN = 'px-2 py-1.5 text-xs text-right tabular-nums whitespace-nowrap';
const headBg = { backgroundColor: 'var(--bg-hover)' };
const subBg = { backgroundColor: 'var(--bg-subtle)' };

const n = (v: number) => inr(v);

export default function EmployeeDossier({ employees }: { employees: DossierEmployeeOption[] }) {
  const toast = useToast();
  const [employeeId, setEmployeeId] = usePersistedState<number | ''>('employeeId', '');
  const [dossier, setDossier] = useState<Dossier | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (id: number) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/employee/dossier?employeeId=${id}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load dossier');
      setDossier(j.data);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load dossier');
      setDossier(null);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  const monthRow = (r: { payDays: number; presentDays: number; earnings: number[]; gross: number; statutory: StatCols; otherDeductions: number[]; dedTotal: number; net: number; pms?: { fixed: number; net: number } }, label: string, bold = false) => (
    <tr key={label} style={bold ? { ...subBg, fontWeight: 700 } : { borderTop: '1px solid var(--border-main)' }}>
      <td className={`${td} font-medium`}>{label}</td>
      <td className={tdN}>{r.payDays}</td>
      <td className={tdN}>{r.presentDays}</td>
      {r.earnings.map((v, i) => <td key={i} className={tdN}>{n(v)}</td>)}
      <td className={tdN}>{n(r.gross)}</td>
      <td className={tdN}>{n(r.statutory.pf)}</td>
      <td className={tdN}>{n(r.statutory.pt)}</td>
      <td className={tdN}>{n(r.statutory.tds)}</td>
      <td className={tdN}>{n(r.statutory.lwf)}</td>
      {r.otherDeductions.map((v, i) => <td key={`d${i}`} className={tdN}>{n(v)}</td>)}
      <td className={tdN}>{n(r.dedTotal)}</td>
      <td className={tdN}>{n(r.net)}</td>
      <td className={tdN}>{n(r.pms?.fixed ?? 0)}</td>
      <td className={tdN}>{n(r.pms?.net ?? 0)}</td>
    </tr>
  );

  return (
    <SectionCard
      title="Employee Dossier"
      description="Per-employee KUN summary — information, classification changes, salary detail, statutory and leave. Pick an employee to load; Export Excel produces the multi-sheet workbook."
      actions={
        <div className="flex items-end gap-2">
          <div className="w-64">
            <SearchableSelect
              options={employees.map((e) => ({ label: e.label, value: e.id }))}
              value={employeeId}
              onChange={(v) => {
                const id = v === '' ? '' : Number(v);
                setEmployeeId(id);
                setDossier(null);
                if (id !== '') void load(id);
              }}
              placeholder="Select an employee…"
            />
          </div>
          {dossier && (
            <>
              <PreviewButton source={`/api/reports/employee/dossier?employeeId=${employeeId}&format=xlsx`} title="Employee Dossier" fileName={`employee-dossier-${employeeId}.xlsx`} />
              <Button
                variant="secondary" size="sm"
                onClick={() => downloadUrl(`/api/reports/employee/dossier?employeeId=${employeeId}&format=xlsx`)}
                leftIcon={<Icon name="export" size={14} />}
              >
                Export Excel
              </Button>
            </>
          )}
        </div>
      }
    >
      {loading && <div className="px-4 py-6 text-sm" style={{ color: 'var(--text-muted)' }}>Loading…</div>}
      {!loading && !dossier && <div className="px-4 py-6 text-sm" style={{ color: 'var(--text-muted)' }}>Select an employee to load their dossier.</div>}
      {dossier && (
        <div className="space-y-6 pt-2">
          {/* Employee Information */}
          <div>
            <div className="mb-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Employee Information</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-1">
              {dossier.info.map(([k, v]) => (
                <div key={k} className="flex justify-between border-b py-1" style={{ borderColor: 'var(--border-main)' }}>
                  <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>{k}</span>
                  <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>{v ?? '—'}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Classification changes */}
          {dossier.classificationChanges.length > 0 && (
            <div>
              <div className="mb-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Classification Changes</div>
              <table className="w-full text-xs">
                <thead><tr style={headBg}>
                  <th className={th}>Effective date</th><th className={th}>Classification</th><th className={th}>Previous</th><th className={th}>Changed</th>
                </tr></thead>
                <tbody>
                  {dossier.classificationChanges.map((c, i) => (
                    <tr key={i} style={{ borderTop: '1px solid var(--border-main)' }}>
                      <td className={td}>{c.effectiveDate}</td><td className={td}>{c.classification}</td>
                      <td className={td}>{c.previous ?? '—'}</td><td className={td}>{c.changed ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Yearly salary */}
          <div>
            <div className="mb-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Yearly Salary Details</div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead><tr style={headBg}>
                  <th className={th}>Salary Heads</th>
                  {dossier.yearly.fys.map((f) => <th key={f} className={thN}>{f}</th>)}
                  <th className={thN}>Total</th>
                </tr></thead>
                <tbody>
                  {dossier.yearly.heads.map((h) => (
                    <tr key={h.label} style={{ borderTop: '1px solid var(--border-main)' }}>
                      <td className={td}>{h.label}</td>
                      {h.byFy.map((v, i) => <td key={i} className={tdN}>{n(v)}</td>)}
                      <td className={`${tdN} font-semibold`}>{n(h.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Monthly salary */}
          <div>
            <div className="mb-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Monthly Salary Details</div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs" style={{ minWidth: 1200 }}>
                <thead><tr style={headBg}>
                  <th className={th}>Month Year</th><th className={thN}>PayDays</th><th className={thN}>Present</th>
                  {dossier.salaryHeads.map((h) => <th key={h} className={thN}>{h}</th>)}
                  <th className={thN}>Gross Total</th>
                  <th className={thN}>PF</th><th className={thN}>PT</th><th className={thN}>TDS</th><th className={thN}>LWF</th>
                  {dossier.deductionHeads.map((h) => <th key={h} className={thN}>{h}</th>)}
                  <th className={thN}>Ded. Total</th><th className={thN}>Net Amount</th>
                  <th className={thN}>PMS INC FI</th><th className={thN}>PMS NET</th>
                </tr></thead>
                <tbody>
                  {dossier.monthly.fys.map((b) => (
                    <tbody key={b.fy}>
                      {b.rows.map((r) => monthRow(r, r.monthLabel))}
                      {monthRow(b.subTotal, `Sub Total ${b.fy}`, true)}
                    </tbody>
                  ))}
                  {monthRow(dossier.monthly.grandTotal, 'Grand Total', true)}
                </tbody>
              </table>
            </div>
          </div>

          {/* Theoretical salary */}
          <div>
            <div className="mb-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              Theoretical Salary Info. <span className="font-normal" style={{ color: 'var(--text-muted)' }}>— the fixed structure in force each month, at full attendance</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs" style={{ minWidth: 900 }}>
                <thead><tr style={headBg}>
                  <th className={th}>Month Year</th><th className={thN}>PayDays</th>
                  {dossier.salaryHeads.map((h) => <th key={h} className={thN}>{h}</th>)}
                  <th className={thN}>Gross Total</th>
                  {dossier.deductionHeads.map((h) => <th key={h} className={thN}>{h}</th>)}
                  <th className={thN}>Ded. Total</th><th className={thN}>Net Amount</th>
                </tr></thead>
                <tbody>
                  {dossier.theoretical.fys.map((b) => (
                    <tbody key={b.fy}>
                      {b.rows.map((r) => (
                        <tr key={r.monthLabel} style={{ borderTop: '1px solid var(--border-main)' }}>
                          <td className={td}>{r.monthLabel}</td><td className={tdN}>{r.payDays}</td>
                          {r.earnings.map((v, i) => <td key={i} className={tdN}>{n(v)}</td>)}
                          <td className={tdN}>{n(r.gross)}</td>
                          {r.deductions.map((v, i) => <td key={`d${i}`} className={tdN}>{n(v)}</td>)}
                          <td className={tdN}>{n(r.dedTotal)}</td><td className={tdN}>{n(r.net)}</td>
                        </tr>
                      ))}
                      <tr style={subBg}>
                        <td className={`${td} font-semibold`}>Sub Total {b.fy}</td><td className={`${tdN} font-semibold`}>{b.subTotal.payDays}</td>
                        {b.subTotal.earnings.map((v, i) => <td key={i} className={`${tdN} font-semibold`}>{n(v)}</td>)}
                        <td className={`${tdN} font-semibold`}>{n(b.subTotal.gross)}</td>
                        {b.subTotal.deductions.map((v, i) => <td key={`d${i}`} className={`${tdN} font-semibold`}>{n(v)}</td>)}
                        <td className={`${tdN} font-semibold`}>{n(b.subTotal.dedTotal)}</td><td className={`${tdN} font-semibold`}>{n(b.subTotal.net)}</td>
                      </tr>
                    </tbody>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>Salary rate changed {dossier.revisionCount} time(s).</div>
          </div>

          {/* Statutory */}
          <div>
            <div className="mb-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Statutory Information</div>
            <table className="text-xs" style={{ minWidth: 480 }}>
              <thead><tr style={headBg}>
                <th className={th}>FY</th><th className={th}></th>
                <th className={thN}>PF</th><th className={thN}>ESI</th><th className={thN}>PT</th><th className={thN}>TDS</th>
              </tr></thead>
              <tbody>
                {dossier.statutory.map((f) => (
                  <Fragment2 key={f.fy}>
                    <tr style={{ borderTop: '1px solid var(--border-main)' }}>
                      <td className={td}>{f.fy}</td><td className={td}>Employee</td>
                      <td className={tdN}>{n(f.employee.pf)}</td><td className={tdN}>{n(f.employee.esi)}</td>
                      <td className={tdN}>{n(f.employee.pt)}</td><td className={tdN}>{n(f.employee.tds)}</td>
                    </tr>
                    <tr>
                      <td className={td} /><td className={td}>Employer</td>
                      <td className={tdN}>{n(f.employer.pf)}</td><td className={tdN}>{n(f.employer.esi)}</td>
                      <td className={tdN} /><td className={tdN} />
                    </tr>
                  </Fragment2>
                ))}
              </tbody>
            </table>
          </div>

          {/* Leave summary */}
          <div>
            <div className="mb-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Leave Summary</div>
            <table className="text-xs" style={{ minWidth: 700 }}>
              <thead><tr style={headBg}>
                <th className={th}>Year</th><th className={th}>Leave Name</th>
                <th className={thN}>Previous Bal.</th><th className={thN}>Allotted</th><th className={thN}>Availed</th>
                <th className={thN}>Encashed</th><th className={thN}>Lapsed</th><th className={thN}>Adjusted</th><th className={thN}>Cl. Balance</th>
              </tr></thead>
              <tbody>
                {dossier.leaveSummary.map((l, i) => (
                  <tr key={i} style={{ borderTop: '1px solid var(--border-main)' }}>
                    <td className={td}>{l.year}</td><td className={td}>{l.leave}</td>
                    <td className={tdN}>{l.opening}</td><td className={tdN}>{l.allotted}</td><td className={tdN}>{l.availed}</td>
                    <td className={tdN}>{l.encashed}</td><td className={tdN}>{l.lapsed}</td><td className={tdN}>{l.adjusted}</td><td className={tdN}>{l.closing}</td>
                  </tr>
                ))}
                {dossier.leaveSummary.length === 0 && (
                  <tr><td colSpan={9} className={`${td} py-4 text-center`} style={{ color: 'var(--text-muted)' }}>No leave balances on record.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </SectionCard>
  );
}

function Fragment2({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
