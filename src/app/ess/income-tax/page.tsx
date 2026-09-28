/**
 * Employee Self Service — Income Tax / TDS Investment Declaration.
 * Self-service: always the logged-in user's own employee record, resolved
 * server-side (never taken from the client). An employee picks their
 * regime for the financial year — Old (with 80C/80D/etc. deductions and
 * HRA exemption) or New (standard deduction auto-applied, only "other
 * income" declared) — and submits it for HR approval.
 *
 * Submitting again for the same financial year creates a new declaration
 * rather than editing the old one, so the approval history is preserved;
 * the latest APPROVED row is what payroll's TDS engine actually uses.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { Button, PageHeader, SearchableSelect, SectionCard, Spinner, StatusBadge, statusTone, useToast, type BadgeTone } from '@/components/ui';
import FilePicker from '@/components/ui/FilePicker';

type Regime = 'OLD' | 'NEW';

interface Declaration {
  id: number;
  financialYear: number;
  regime: Regime;
  section80C: string;
  section80D: string;
  section80CCD: string;
  section80G: string;
  section80E: string;
  section80TTA: string;
  otherDeductions: string;
  hraExemption: string;
  otherIncome: string;
  status: string;
  rejectionReason: string | null;
  remarks: string | null;
  createdAt: string;
}

const OLD_REGIME_FIELDS: { key: keyof typeof INITIAL_FORM; label: string; help: string; max?: number }[] = [
  { key: 'section80C', label: 'Section 80C', help: 'PF, ELSS, LIC, PPF, etc.', max: 150000 },
  { key: 'section80D', label: 'Section 80D', help: 'Health insurance premium', max: 100000 },
  { key: 'section80CCD', label: 'Section 80CCD', help: 'NPS contribution', max: 50000 },
  { key: 'hraExemption', label: 'HRA Exemption', help: 'Claimed HRA exemption' },
  { key: 'section80G', label: 'Section 80G', help: 'Donations' },
  { key: 'section80E', label: 'Section 80E', help: 'Education loan interest' },
  { key: 'section80TTA', label: 'Section 80TTA', help: 'Savings account interest', max: 10000 },
  { key: 'otherDeductions', label: 'Other Deductions', help: 'Any other declared deduction' },
];

const INITIAL_FORM = {
  section80C: '', section80D: '', section80CCD: '', section80G: '', section80E: '',
  section80TTA: '', otherDeductions: '', hraExemption: '', otherIncome: '', remarks: '',
};

function fmt(n: string | number) {
  return Number(n ?? 0).toLocaleString('en-IN');
}

export default function IncomeTaxPage() {
  const [declarations, setDeclarations] = useState<Declaration[]>([]);
  const [currentFinancialYear, setCurrentFinancialYear] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const toast = useToast();

  const [regime, setRegime] = useState<Regime>('NEW');
  const [form, setForm] = useState(INITIAL_FORM);
  const [submitting, setSubmitting] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/workforce/tds-declaration?scope=mine');
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Failed to load');
      }
      const json = await res.json();
      setDeclarations(json.data ?? []);
      setCurrentFinancialYear(json.currentFinancialYear ?? null);
      setRegime(json.defaultRegime === 'OLD' ? 'OLD' : 'NEW');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const latestForYear = currentFinancialYear
    ? declarations.find((d) => d.financialYear === currentFinancialYear)
    : undefined;

  const handleSubmit = async () => {
    if (!currentFinancialYear) return;
    setSubmitting(true);
    try {
      const body: Record<string, unknown> = {
        financialYear: currentFinancialYear,
        regime,
        otherIncome: form.otherIncome || 0,
        remarks: form.remarks || undefined,
      };
      if (regime === 'OLD') {
        for (const f of OLD_REGIME_FIELDS) body[f.key] = form[f.key] || 0;
      }
      const res = await fetch('/api/workforce/tds-declaration', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Submission failed');
      }
      toast.success('Declaration submitted for HR approval.');
      setForm(INITIAL_FORM);
      await fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Submission failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Self Service"
        title="Income Tax — Regime & Investment Declaration"
        description="Pick your tax regime for the financial year and declare your investments — submitted for HR approval."
      />

      {loading ? (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      ) : (
        <>
          {latestForYear && (
            <SectionCard
              title={`Current declaration — FY ${currentFinancialYear}-${String((currentFinancialYear ?? 0) + 1).slice(-2)}`}
              actions={
                <StatusBadge tone={statusTone(latestForYear.status)} dot>
                  {latestForYear.status.replace('_', ' ')}
                </StatusBadge>
              }
            >
              <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                Regime: <strong>{latestForYear.regime}</strong>
                {latestForYear.regime === 'OLD' && (
                  <> · 80C ₹{fmt(latestForYear.section80C)} · 80D ₹{fmt(latestForYear.section80D)} · HRA ₹{fmt(latestForYear.hraExemption)}</>
                )}
                {latestForYear.regime === 'NEW' && latestForYear.otherIncome !== '0' && <> · Other income ₹{fmt(latestForYear.otherIncome)}</>}
              </p>
              {latestForYear.status === 'rejected' && latestForYear.rejectionReason && (
                <p className="mt-1 text-sm" style={{ color: 'var(--color-danger)' }}>Rejected: {latestForYear.rejectionReason}</p>
              )}
              <p className="mt-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                Submitting a new declaration below replaces this one for FY {currentFinancialYear}.
              </p>

              {/* Old-regime deductions have to be evidenced. Without an upload
                  path the employee could declare but never prove, which is the
                  usual reason HR rejects a declaration. Proofs attach only
                  while the declaration is still awaiting review. */}
              {latestForYear.regime === 'OLD' && (
                <ProofSection declarationId={latestForYear.id} editable={latestForYear.status === 'pending_hr'} />
              )}
            </SectionCard>
          )}

          <SectionCard
            title={`${latestForYear ? 'Amend declaration' : 'New declaration'} — FY ${currentFinancialYear}-${String((currentFinancialYear ?? 0) + 1).slice(-2)}`}
          >
            <div className="mb-5">
              <label className="mb-2 block text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
                Tax Regime
              </label>
              <div className="inline-flex overflow-hidden rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
                {(['OLD', 'NEW'] as Regime[]).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRegime(r)}
                    className="px-6 py-2 text-sm font-medium transition-colors"
                    style={{
                      backgroundColor: regime === r ? 'var(--primary)' : 'var(--bg-card)',
                      color: regime === r ? 'var(--primary-foreground, #fff)' : 'var(--text-primary)',
                    }}
                  >
                    {r === 'OLD' ? 'Old Regime' : 'New Regime'}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                {regime === 'OLD'
                  ? 'Old Regime lets you claim deductions (80C, 80D, HRA, etc.) against your taxable income.'
                  : 'New Regime applies a flat standard deduction automatically — no investment proofs needed.'}
              </p>
            </div>

            {regime === 'OLD' ? (
              <div className="grid grid-cols-2 gap-4">
                {OLD_REGIME_FIELDS.map((f) => (
                  <div key={f.key}>
                    <label className="mb-1 block text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                      {f.label}{f.max ? ` (max ₹${f.max.toLocaleString('en-IN')})` : ''}
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={f.max}
                      value={form[f.key]}
                      onChange={(e) => setForm((s) => ({ ...s, [f.key]: e.target.value }))}
                      placeholder="0"
                      className="form-control"
                    />
                    <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>{f.help}</p>
                  </div>
                ))}
              </div>
            ) : (
              <div className="max-w-sm">
                <label className="mb-1 block text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Other Income</label>
                <input
                  type="number"
                  min={0}
                  value={form.otherIncome}
                  onChange={(e) => setForm((s) => ({ ...s, otherIncome: e.target.value }))}
                  placeholder="0"
                  className="form-control"
                />
                <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>e.g. interest income — increases taxable income</p>
              </div>
            )}

            <div className="mt-4">
              <label className="mb-1 block text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Remarks (optional)</label>
              <textarea
                value={form.remarks}
                onChange={(e) => setForm((s) => ({ ...s, remarks: e.target.value }))}
                rows={2}
                className="form-control"
              />
            </div>

            <Button
              onClick={handleSubmit}
              disabled={!currentFinancialYear}
              loading={submitting}
              variant="primary"
              className="mt-4"
            >
              Submit Declaration
            </Button>
          </SectionCard>

          {declarations.length > 0 && (
            <SectionCard title="Declaration History" count={declarations.length} flush>
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead>
                    <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                      <th className="px-4 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>FY</th>
                      <th className="px-4 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Regime</th>
                      <th className="px-4 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Submitted</th>
                      <th className="px-4 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {declarations.map((d, i) => (
                      <tr key={d.id} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
                        <td className="px-4 py-2.5" style={{ color: 'var(--text-primary)' }}>{d.financialYear}-{String(d.financialYear + 1).slice(-2)}</td>
                        <td className="px-4 py-2.5" style={{ color: 'var(--text-primary)' }}>{d.regime}</td>
                        <td className="px-4 py-2.5" style={{ color: 'var(--text-primary)' }}>{new Date(d.createdAt).toLocaleDateString('en-IN')}</td>
                        <td className="px-4 py-2.5">
                          <StatusBadge tone={statusTone(d.status)} dot>{d.status.replace('_', ' ')}</StatusBadge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          )}
        </>
      )}
    </div>
  );
}

const PROOF_SECTIONS = ['80C', '80D', '80CCD', '80G', '80E', '80TTA', 'HRA', 'OTHER'] as const;

interface Proof {
  id: number;
  declarationId: number;
  section: string;
  amount: number;
  description: string | null;
  documentUrl: string | null;
  status: string;
  rejectionReason: string | null;
}

const PROOF_TONE: Record<string, BadgeTone> = {
  pending: 'warning',
  verified: 'success',
  rejected: 'danger',
};

function ProofSection({ declarationId, editable }: { declarationId: number; editable: boolean }) {
  const [proofs, setProofs] = useState<Proof[]>([]);
  const [section, setSection] = useState<string>('80C');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  const load = useCallback(async () => {
    const res = await fetch('/api/workforce/my-tds-proofs');
    if (!res.ok) return;
    const json: { data: Proof[] } = await res.json();
    // The endpoint returns every proof this employee has filed; show only the
    // ones belonging to the declaration on screen.
    setProofs((json.data ?? []).filter((p) => p.declarationId === declarationId));
  }, [declarationId]);

  useEffect(() => { void load(); }, [load]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amount || Number(amount) < 0) { toast.error('Enter the amount this proof covers.'); return; }
    setBusy(true);
    try {
      const fd = new FormData();
      fd.set('declarationId', String(declarationId));
      fd.set('section', section);
      fd.set('amount', amount);
      if (description) fd.set('description', description);
      if (file) fd.set('file', file);
      const res = await fetch('/api/workforce/my-tds-proofs', { method: 'POST', body: fd });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Upload failed');
      setAmount(''); setDescription(''); setFile(null);
      await load();
      toast.success('Proof uploaded successfully.');
    } catch (e2) {
      toast.error(e2 instanceof Error ? e2.message : 'Upload failed');
    } finally { setBusy(false); }
  };

  return (
    <div className="mt-4 border-t pt-3" style={{ borderColor: 'var(--border-main)' }}>
      <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Investment Proofs</h3>
      <p className="mb-2 text-xs" style={{ color: 'var(--text-muted)' }}>
        Old-regime deductions need evidence. HR verifies each proof before approving the declaration.
      </p>

      {proofs.length > 0 && (
        <div className="mb-3 overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead>
              <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                <th className="px-4 py-2 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Section</th>
                <th className="px-4 py-2 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Amount</th>
                <th className="px-4 py-2 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Description</th>
                <th className="px-4 py-2 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>File</th>
                <th className="px-4 py-2 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {proofs.map((p, i) => (
                <tr key={p.id} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
                  <td className="px-4 py-2" style={{ color: 'var(--text-primary)' }}>{p.section}</td>
                  <td className="px-4 py-2 tabular-nums" style={{ color: 'var(--text-primary)' }}>₹{p.amount.toLocaleString('en-IN')}</td>
                  <td className="px-4 py-2" style={{ color: 'var(--text-primary)' }}>{p.description ?? '—'}</td>
                  <td className="px-4 py-2">
                    {p.documentUrl ? <a href={p.documentUrl} className="text-xs font-medium" style={{ color: 'var(--primary)' }}>View</a> : '—'}
                  </td>
                  <td className="px-4 py-2">
                    <StatusBadge tone={PROOF_TONE[p.status] ?? 'neutral'}>{p.status}</StatusBadge>
                    {p.rejectionReason && <span className="ml-2 text-xs" style={{ color: 'var(--color-danger)' }}>({p.rejectionReason})</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editable ? (
        <form onSubmit={add} className="space-y-2">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <SearchableSelect
              value={section}
              options={PROOF_SECTIONS.map((sx) => ({ value: sx, label: sx }))}
              onChange={(v) => { if (v !== '') setSection(String(v)); }}
              placeholder="Section"
            />
            <input
              type="number"
              min="0"
              step="1"
              placeholder="Amount"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="form-control"
            />
            <input
              placeholder="Description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="form-control"
            />
          </div>
          <FilePicker
            accept=".pdf,.jpg,.jpeg,.png"
            fileName={file?.name}
            hint="PDF, JPG or PNG — the document proving this deduction (optional)"
            onChange={setFile}
          />
          <Button type="submit" variant="primary" size="sm" loading={busy}>
            Add Proof
          </Button>
        </form>
      ) : (
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          This declaration has already been reviewed — proofs can no longer be added to it.
        </p>
      )}
    </div>
  );
}
