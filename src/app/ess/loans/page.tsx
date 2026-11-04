/**
 * Employee Self Service — My Loans. Apply for a loan/advance, view
 * application status, active loans, outstanding balance, and repayment
 * schedule.
 */

'use client';

import { useState, useEffect, useCallback, Fragment } from 'react';
import { Button, KPICard, KPIGrid, PageHeader, PreviewButton, SearchableSelect, SectionCard, Spinner, StatusBadge, StatusFilterTabs, statusTone, useToast, type BadgeTone } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, monthKey, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';
import Icon from '@/components/layout/NavIcons';
import { handleExport, exportBlob, type ExportOptions } from '@/lib/export-utils';
import ApplyLoanOnBehalfModal, { fetchOnBehalfOptions, type OnBehalfOptions } from '@/components/loans/ApplyLoanOnBehalfModal';

/** A loan this login raised for someone else (GET /api/payroll/loans/on-behalf?view=raised). */
interface RaisedLoan {
  id: number;
  code: string;
  status: string;
  principal: string;
  installmentAmount: string;
  tenureMonths: number;
  createdAt: string;
  rejectionReason: string | null;
  employee: string;
  loanType: string;
  raisedBy: string;
}

interface LoanType {
  id: number;
  code: string;
  name: string;
  description: string | null;
  minAmount: string | null;
  maxAmount: string | null;
  maxPercentOfNetSalary: string | null;
  /** This employee's ceiling (master % of their net salary, capped by max slab); null = none. */
  maxAllowed: number | null;
}

interface Installment {
  id: number;
  installmentNumber: number;
  dueDate: string;
  totalAmount: string;
  status: string;
}

interface Loan {
  id: number;
  code: string;
  principal: string;
  tenureMonths: number;
  installmentAmount: string;
  outstandingBalance: string;
  installmentsPaid: number;
  status: string;
  createdAt: string;
  loanType: { code: string; name: string };
  installments: Installment[];
}

const STATUS_TONE: Record<string, BadgeTone> = {
  pending: 'warning',
  approved: 'info',
  active: 'success',
  closed: 'neutral',
  rejected: 'danger',
  written_off: 'neutral',
};

// Loan lifecycle: requested -> approved -> disbursed (active) -> closed, or rejected / written off.
const LOAN_STATUSES = ['pending', 'approved', 'rejected', 'active', 'closed', 'written_off'];
const LOAN_PILL_TONES = { active: 'default', closed: 'neutral', written_off: 'neutral' } as const;
const LOAN_FILTER_DEFS: FilterDef<Loan>[] = [
  { key: 'loanType', label: 'Loan Types', get: (l) => l.loanType.name },
  // Month the loan was applied for.
  { key: 'month', label: 'Months', get: (l) => monthKey(l.createdAt), format: formatMonthKey, sort: 'desc' },
];
const getLoanStatus = (l: { status: string }) => l.status;

function money(v: string | number) {
  return Number(v).toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
}

export default function EssLoansPage() {
  const [loans, setLoans] = useState<Loan[]>([]);
  const [types, setTypes] = useState<LoanType[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const toast = useToast();
  // "Apply for team member": who this login may apply for (hidden when nobody).
  const [applyOpen, setApplyOpen] = useState(false);
  const [onBehalf, setOnBehalf] = useState<OnBehalfOptions | null>(null);
  // Own loans someone else raised, and loans this login raised for others.
  const [raisedBy, setRaisedBy] = useState<Record<number, string>>({});
  const [raised, setRaised] = useState<RaisedLoan[]>([]);
  const loadOnBehalf = useCallback(async () => {
    const [opts, forMe, mine] = await Promise.all([
      fetchOnBehalfOptions(),
      fetch('/api/payroll/loans/on-behalf?view=for-me').then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch('/api/payroll/loans/on-behalf?view=raised').then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    setOnBehalf(opts);
    setRaisedBy(forMe?.raisedBy ?? {});
    setRaised(mine?.data ?? []);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-then-set on mount
    void loadOnBehalf();
  }, [loadOnBehalf]);
  const tabs = useStatusTabs(loans, getLoanStatus, { statuses: LOAN_STATUSES, tones: LOAN_PILL_TONES });
  const f = useTableFilters(tabs.filtered, LOAN_FILTER_DEFS);

  const [form, setForm] = useState({ loanTypeId: '', principal: '', tenureMonths: '', remarks: '' });

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [loansRes, typesRes] = await Promise.all([
        fetch('/api/workforce/my-loans'),
        fetch('/api/workforce/my-loans/types'),
      ]);
      if (!loansRes.ok) throw new Error((await loansRes.json().catch(() => ({}))).error ?? 'Failed to load loans');
      if (!typesRes.ok) throw new Error((await typesRes.json().catch(() => ({}))).error ?? 'Failed to load loan types');
      const loansJson = await loansRes.json();
      const typesJson = await typesRes.json();
      setLoans(loansJson.data ?? []);
      setTypes(typesJson.data ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  // Shared by the export buttons and Preview, so the preview is exactly the saved file.
  function loansExportOptions(format: 'csv' | 'excel' | 'pdf'): ExportOptions {
    const exportData = loans.map(l => ({
      'Code': l.code,
      'Type': l.loanType.name,
      'Principal': Number(l.principal).toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }),
      'Tenure': `${l.tenureMonths} months`,
      'EMI': Number(l.installmentAmount).toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }),
      'Outstanding': Number(l.outstandingBalance).toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }),
      'Paid Installments': l.installmentsPaid,
      'Status': l.status,
      'Created': new Date(l.createdAt).toLocaleDateString('en-IN', { timeZone: 'UTC' }),
    }));

    return {
      filename: 'loans-applications',
      data: exportData,
      format,
      title: 'Loan Applications',
    };
  }
  function exportLoansData(format: 'csv' | 'excel' | 'pdf') {
    handleExport(loansExportOptions(format));
  }

  async function applyForLoan(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch('/api/workforce/my-loans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          loanTypeId: form.loanTypeId,
          principal: form.principal,
          tenureMonths: form.tenureMonths,
          remarks: form.remarks || null,
        }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Failed to submit application');
      }
      setForm({ loanTypeId: '', principal: '', tenureMonths: '', remarks: '' });
      toast.success('Loan application submitted for approval.');
      await fetchAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to submit application');
    } finally {
      setSubmitting(false);
    }
  }

  const activeLoans = loans.filter((l) => l.status === 'active');
  const totalOutstanding = activeLoans.reduce((sum, l) => sum + Number(l.outstandingBalance), 0);
  const selectedType = types.find((t) => String(t.id) === form.loanTypeId);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Self Service"
        title="My Loans"
        description="Apply for a loan or advance, then track its status, outstanding balance and repayment schedule."
        actions={
          <>
            {/* Team leads (their team) and HR / admin (anyone) can apply for someone else. */}
            {onBehalf?.employees.length ? (
              <Button variant="secondary" size="sm" onClick={() => setApplyOpen(true)}>
                Apply for team member
              </Button>
            ) : null}
            <PreviewButton
              source={() => exportBlob(loansExportOptions('pdf')).then((x) => x.blob)}
              title="Loan Applications — export"
              fileName="loans-applications.pdf"
              variant="primary"
              size="sm"
              disabled={loans.length === 0}
            />
            <Button
              variant="primary"
              size="sm"
              onClick={() => exportLoansData('csv')}
              disabled={loans.length === 0}
              title="Download as CSV"
              leftIcon={<Icon name="download" size={14} />}
            >
              CSV
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => exportLoansData('excel')}
              disabled={loans.length === 0}
              title="Download as Excel"
              leftIcon={<Icon name="download" size={14} />}
            >
              Excel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => exportLoansData('pdf')}
              disabled={loans.length === 0}
              title="Download as PDF"
              leftIcon={<Icon name="download" size={14} />}
            >
              PDF
            </Button>
          </>
        }
      />

      <ApplyLoanOnBehalfModal open={applyOpen} onClose={() => setApplyOpen(false)} onCreated={() => void loadOnBehalf()} options={onBehalf} />

      {loading ? (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      ) : (
        <>
          <KPIGrid columns={3}>
            <KPICard label="Active Loans" value={activeLoans.length} tone="info" icon={<Icon name="loan" size={16} />} />
            <KPICard label="Outstanding Balance" value={money(totalOutstanding)} tone="warning" icon={<Icon name="payroll" size={16} />} />
            <KPICard label="Total Applications" value={loans.length} tone="accent" icon={<Icon name="document" size={16} />} />
          </KPIGrid>

          <SectionCard title="Apply for a Loan / Advance">
            <form onSubmit={applyForLoan}>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <SearchableSelect
                  value={form.loanTypeId}
                  options={types.map((t) => ({ value: t.id, label: t.name }))}
                  onChange={(v) => setForm({ ...form, loanTypeId: String(v) })}
                  placeholder="Select loan type"
                />
                <input
                  className="form-control"
                  type="number"
                  min={selectedType?.minAmount ?? '0'}
                  max={selectedType?.maxAllowed ?? undefined}
                  step="0.01"
                  placeholder="Amount"
                  value={form.principal}
                  onChange={(e) => setForm({ ...form, principal: e.target.value })}
                  required
                />
                <input
                  className="form-control"
                  type="number" step="any"
                  min="1"
                  placeholder="No. of months"
                  value={form.tenureMonths}
                  onChange={(e) => setForm({ ...form, tenureMonths: e.target.value })}
                  required
                />
                <input
                  className="form-control"
                  placeholder="Remarks (optional)"
                  value={form.remarks}
                  onChange={(e) => setForm({ ...form, remarks: e.target.value })}
                />
              </div>
              {selectedType && (selectedType.minAmount || selectedType.maxAllowed != null || selectedType.maxAmount) && (
                <div className="mt-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                  Permissible range: {selectedType.minAmount ? money(selectedType.minAmount) : 'No min'} – {selectedType.maxAllowed != null ? money(selectedType.maxAllowed) : selectedType.maxAmount ? money(selectedType.maxAmount) : 'No max'}
                  {selectedType.maxPercentOfNetSalary && selectedType.maxAllowed != null && ` (up to ${Number(selectedType.maxPercentOfNetSalary)}% of your monthly net salary)`}
                </div>
              )}
              <div className="mt-4">
                <Button type="submit" variant="primary" loading={submitting}>
                  {submitting ? 'Submitting…' : 'Submit Application'}
                </Button>
              </div>
            </form>
          </SectionCard>

          {raised.length > 0 && (
            <SectionCard title="Loans I raised for others" count={raised.length} flush>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                      {['Code', 'Employee', 'Type', 'Amount', 'EMI', 'Raised on', 'Raised by', 'Status'].map((h) => (
                        <th key={h} className={`px-4 py-2.5 text-xs font-medium ${h === 'Amount' || h === 'EMI' ? 'text-right' : 'text-left'}`} style={{ color: 'var(--text-secondary)' }}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {raised.map((r, idx) => (
                      <tr key={r.id} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: idx % 2 === 1 ? 'var(--bg-subtle)' : 'transparent' }}>
                        <td className="px-4 py-2 font-medium" style={{ color: 'var(--text-primary)' }}>{r.code}</td>
                        <td className="px-4 py-2" style={{ color: 'var(--text-primary)' }}>{r.employee}</td>
                        <td className="px-4 py-2" style={{ color: 'var(--text-primary)' }}>{r.loanType}</td>
                        <td className="px-4 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(r.principal)}</td>
                        <td className="px-4 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(r.installmentAmount)}</td>
                        <td className="px-4 py-2" style={{ color: 'var(--text-secondary)' }}>{new Date(r.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</td>
                        <td className="px-4 py-2" style={{ color: 'var(--text-secondary)' }}>{r.raisedBy}</td>
                        <td className="px-4 py-2" title={r.rejectionReason ?? undefined}>
                          <StatusBadge tone={STATUS_TONE[r.status] ?? 'neutral'}>{r.status}</StatusBadge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          )}

          <SectionCard title="My Applications &amp; Loans" count={loans.length} flush>
            <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-3">
              <StatusFilterTabs tabs={tabs} className="" />
              {f.controls}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                    <th className="px-4 py-2.5 text-left text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Code</th>
                    <th className="px-4 py-2.5 text-left text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Type</th>
                    <th className="px-4 py-2.5 text-right text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Amount</th>
                    <th className="px-4 py-2.5 text-left text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Tenure</th>
                    <th className="px-4 py-2.5 text-right text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>EMI</th>
                    <th className="px-4 py-2.5 text-right text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Outstanding</th>
                    <th className="px-4 py-2.5 text-left text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Status</th>
                    <th className="px-4 py-2.5 text-right text-xs font-medium" style={{ color: 'var(--text-secondary)' }} />
                  </tr>
                </thead>
                <tbody>
                  {f.filtered.length === 0 && (
                    <tr><td colSpan={8} className="px-4 py-6 text-center" style={{ color: 'var(--text-muted)' }}>{tabs.value ? `No ${tabs.value.replace('_', ' ')} loans.` : 'No loan applications yet.'}</td></tr>
                  )}
                  {f.filtered.map((l, idx) => {
                    const expanded = expandedId === l.id;
                    return (
                      <Fragment key={l.id}>
                        <tr style={{ borderTop: '1px solid var(--border-main)', backgroundColor: idx % 2 === 1 ? 'var(--bg-subtle)' : 'transparent' }}>
                          <td className="px-4 py-2 font-medium" style={{ color: 'var(--text-primary)' }}>
                            {l.code}
                            {raisedBy[l.id] && <div className="text-[11px] font-normal" style={{ color: 'var(--text-muted)' }}>Raised by {raisedBy[l.id]}</div>}
                          </td>
                          <td className="px-4 py-2" style={{ color: 'var(--text-primary)' }}>{l.loanType.name}</td>
                          <td className="px-4 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(l.principal)}</td>
                          <td className="px-4 py-2 tabular-nums" style={{ color: 'var(--text-secondary)' }}>{l.tenureMonths} mo</td>
                          <td className="px-4 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(l.installmentAmount)}</td>
                          <td className="px-4 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(l.outstandingBalance)}</td>
                          <td className="px-4 py-2">
                            <StatusBadge tone={STATUS_TONE[l.status] ?? 'neutral'}>{l.status}</StatusBadge>
                          </td>
                          <td className="px-4 py-2 text-right">
                            {l.installments.length > 0 && (
                              <Button
                                variant="ghost"
                                size="xs"
                                onClick={() => setExpandedId(expanded ? null : l.id)}
                                leftIcon={<Icon name={expanded ? 'chevron-down' : 'chevron'} size={14} />}
                                style={{ color: 'var(--primary)' }}
                              >
                                {expanded ? 'Hide schedule' : 'View schedule'}
                              </Button>
                            )}
                          </td>
                        </tr>
                        {expanded && (
                          <tr style={{ borderTop: '1px solid var(--border-main)' }}>
                            <td colSpan={8} className="px-4 py-3" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                              <table className="w-full text-xs">
                                <thead>
                                  <tr className="text-left uppercase" style={{ color: 'var(--text-muted)' }}>
                                    <th className="py-1 pr-4">#</th>
                                    <th className="py-1 pr-4">Due Date</th>
                                    <th className="py-1 pr-4">Amount</th>
                                    <th className="py-1 pr-4">Status</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {l.installments.map((i) => (
                                    <tr key={i.id}>
                                      <td className="py-1 pr-4 tabular-nums" style={{ color: 'var(--text-secondary)' }}>{i.installmentNumber}</td>
                                      <td className="py-1 pr-4" style={{ color: 'var(--text-secondary)' }}>{new Date(i.dueDate).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' })}</td>
                                      <td className="py-1 pr-4 tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(i.totalAmount)}</td>
                                      <td className="py-1 pr-4"><StatusBadge tone={statusTone(i.status)}>{i.status}</StatusBadge></td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </>
      )}
    </div>
  );
}
