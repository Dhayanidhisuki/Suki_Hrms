/**
 * Apply for a loan on an employee's behalf — Approvals > Loan Approval
 * ("Apply Loan") and ESS > My Loans ("Apply for team member").
 * The employee list comes from the server: a reporting manager sees only
 * their team, HR / admin everyone. HR / admin can also tick "Approve now"
 * (POST /api/payroll/loans/on-behalf). Without it the request goes through
 * the normal approval flow like an employee's own application.
 */

'use client';

import { useEffect, useMemo, useState } from 'react';
import { Button, Checkbox, OverlayModal, SearchableSelect, Spinner, useToast } from '@/components/ui';

type LoanTypeOpt = { id: number; code: string; name: string; minAmount: string | null; maxAmount: string | null; maxPercentOfNetSalary?: string | null };
export type OnBehalfOptions = { canApproveNow: boolean; employees: { id: number; label: string }[]; loanTypes: LoanTypeOpt[] };

const inr = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 2 });

/** Who the current login may apply for (empty when nobody — the button is then hidden). */
export async function fetchOnBehalfOptions(): Promise<OnBehalfOptions | null> {
  const res = await fetch('/api/payroll/loans/on-behalf');
  if (!res.ok) return null;
  return (await res.json()) as OnBehalfOptions;
}

export default function ApplyLoanOnBehalfModal({
  open,
  onClose,
  onCreated,
  options,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
  options: OnBehalfOptions | null;
}) {
  const toast = useToast();
  const [employeeId, setEmployeeId] = useState<number | ''>('');
  const [loanTypeId, setLoanTypeId] = useState<number | ''>('');
  const [principal, setPrincipal] = useState('');
  const [tenure, setTenure] = useState('');
  const [remarks, setRemarks] = useState('');
  const [approveNow, setApproveNow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the form each time it opens
    setEmployeeId('');
    setLoanTypeId('');
    setPrincipal('');
    setTenure('');
    setRemarks('');
    setApproveNow(false);
    setError(null);
  }, [open]);

  const loanType = options?.loanTypes.find((t) => t.id === loanTypeId);
  const amount = Number(principal);
  const months = Number(tenure);
  const emi = amount > 0 && months > 0 ? Math.round((amount / months) * 100) / 100 : null;
  const limits = useMemo(() => {
    if (!loanType) return null;
    const parts = [loanType.minAmount && `min ₹${inr(Number(loanType.minAmount))}`, loanType.maxAmount && `max ₹${inr(Number(loanType.maxAmount))}`, loanType.maxPercentOfNetSalary && `up to ${Number(loanType.maxPercentOfNetSalary)}% of the employee's monthly net salary`].filter(Boolean);
    return parts.length ? parts.join(' · ') : null;
  }, [loanType]);

  const submit = async () => {
    setError(null);
    if (!employeeId) return setError('Choose the employee');
    if (!loanTypeId) return setError('Choose the loan type');
    if (!(amount > 0)) return setError('Enter the amount');
    if (!(months >= 1 && Number.isInteger(months))) return setError('Enter the tenure in whole months');
    if (loanType?.minAmount && amount < Number(loanType.minAmount)) return setError(`Amount is below the minimum (₹${inr(Number(loanType.minAmount))})`);
    if (loanType?.maxAmount && amount > Number(loanType.maxAmount)) return setError(`Amount is above the maximum (₹${inr(Number(loanType.maxAmount))})`);
    setBusy(true);
    try {
      const res = await fetch('/api/payroll/loans/on-behalf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ employeeId, loanTypeId, principal: amount, tenureMonths: months, remarks: remarks.trim() || null, approveNow }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Could not apply for the loan');
      const who = options?.employees.find((e) => e.id === employeeId)?.label ?? 'the employee';
      toast.success(approveNow ? `Loan ${j.code} created and approved for ${who} — disburse it from Payroll > Loans` : `Loan request ${j.code} raised for ${who} — sent for approval`);
      onCreated();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not apply for the loan');
    } finally {
      setBusy(false);
    }
  };

  const input =
    'mt-1 h-9 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-3 text-sm text-[var(--text-primary)] outline-none transition focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]';
  const label = 'block text-xs font-semibold text-[var(--text-secondary)]';

  return (
    <OverlayModal
      open={open}
      onClose={onClose}
      title="Apply loan for an employee"
      subtitle={options?.canApproveNow ? 'Any employee — you can approve it right away' : 'For a member of your team'}
      size="lg"
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit} disabled={busy || !options?.employees.length}>
            {busy ? 'Saving…' : approveNow ? 'Apply & approve' : 'Apply'}
          </Button>
        </div>
      }
    >
      {!options ? (
        <div className="flex items-center gap-2 py-8 text-sm text-[var(--text-muted)]">
          <Spinner size={16} /> Loading…
        </div>
      ) : !options.employees.length ? (
        <p className="py-6 text-sm text-[var(--text-muted)]">You have no team members to apply for.</p>
      ) : (
        <div className="space-y-4">
          <div>
            <span className={label}>Employee</span>
            <div className="mt-1">
              <SearchableSelect
                value={employeeId}
                options={options.employees.map((e) => ({ value: e.id, label: e.label }))}
                onChange={(v) => setEmployeeId(v === '' ? '' : Number(v))}
                placeholder="Search employee by name or code…"
                typeToSearch
              />
            </div>
          </div>
          <div>
            <span className={label}>Loan type</span>
            <div className="mt-1">
              <SearchableSelect
                value={loanTypeId}
                options={options.loanTypes.map((t) => ({ value: t.id, label: `${t.name} (${t.code})` }))}
                onChange={(v) => setLoanTypeId(v === '' ? '' : Number(v))}
                placeholder="Choose a loan type…"
              />
            </div>
            {limits && <p className="mt-1 text-[11px] text-[var(--text-muted)]">Allowed amount: {limits}</p>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className={label}>
              Amount (₹)
              <input className={input} type="number" min={1} step="0.01" value={principal} onChange={(e) => setPrincipal(e.target.value)} placeholder="50000" />
            </label>
            <label className={label}>
              Tenure (months)
              <input className={input} type="number" min={1} step={1} value={tenure} onChange={(e) => setTenure(e.target.value)} placeholder="10" />
            </label>
          </div>
          {emi != null && (
            <p className="rounded-lg bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-secondary)]">
              Monthly deduction (EMI): <span className="font-semibold text-[var(--text-primary)]">₹{inr(emi)}</span> for {months} month{months === 1 ? '' : 's'} · interest-free
            </p>
          )}
          <label className={label}>
            Reason / remarks (optional)
            <textarea className={`${input} h-20 py-2`} maxLength={500} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="e.g. Medical emergency" />
          </label>
          {options.canApproveNow && (
            <div className="rounded-lg border border-[var(--border-main)] px-3 py-2">
              <Checkbox checked={approveNow} onChange={setApproveNow} label="Approve now (skip the approval flow)" />
              <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                {approveNow ? 'The loan is created already approved — disburse it from Payroll > Loans.' : 'Left off, the request waits in Pending for its approvers.'}
              </p>
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-[var(--color-danger)]">
              {error}
            </p>
          )}
        </div>
      )}
    </OverlayModal>
  );
}
