/**
 * Make a bank transfer file: run, template, whose accounts, payment date —
 * with what the file will hold and who is left out, before it is downloaded.
 * Used by Bank File Generation and Bank Transfer File.
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Alert, Button, DateInput, MonthlyRunPeriod, PreviewButton, SearchableSelect, SectionCard, useToast } from '@/components/ui';
import Icon from '@/components/layout/NavIcons';
import { downloadFile } from '@/lib/downloadUrl';
import { SENDABLE_RUN_STATUSES } from '@/lib/payroll/bank-mail';

interface Template {
  id: number;
  code: string;
  name: string;
  bankName: string;
  fileFormat: string;
  isActive: boolean;
}

interface Run {
  id: number;
  year: number;
  month: number;
  status: string;
}

interface Info {
  employees: number;
  totalAmount: number;
  missing: { employeeCode: string; name: string }[];
  banks: { bank: string; count: number; totalNet: number }[];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const runLabel = (r: Run) => `${MONTHS[r.month - 1]} ${r.year}`;
const rupees = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const labelClass = 'mb-1 block text-xs font-semibold';
const labelStyle = { color: 'var(--text-secondary)' };

export default function BankFileGenerator({ initialRunId = '' }: { initialRunId?: number | '' }) {
  const toast = useToast();
  const [runs, setRuns] = useState<Run[]>([]);
  const [notReady, setNotReady] = useState<Run[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [runId, setRunId] = useState<number | ''>('');
  const [templateId, setTemplateId] = useState<number | ''>('');
  /** '' = every bank, 'only:<bank>' or 'except:<bank>'. */
  const [banks, setBanks] = useState('');
  const [paymentDate, setPaymentDate] = useState('');
  const [info, setInfo] = useState<Info | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [showMissing, setShowMissing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const [runsRes, templatesRes] = await Promise.all([fetch('/api/payroll/runs'), fetch('/api/masters/bank-file-templates?limit=200')]);
        const runsJson = await runsRes.json().catch(() => null);
        const templatesJson = await templatesRes.json().catch(() => null);
        if (!runsRes.ok) throw new Error(runsJson?.error ?? 'Failed to load payroll runs');
        if (!templatesRes.ok) throw new Error(templatesJson?.error ?? 'Failed to load bank file templates');
        if (cancelled) return;
        const all: Run[] = runsJson.data ?? [];
        const ready = all.filter((r) => SENDABLE_RUN_STATUSES.includes(r.status));
        const active: Template[] = (templatesJson.data ?? []).filter((t: Template) => t.isActive);
        setRuns(ready);
        setNotReady(all.filter((r) => !SENDABLE_RUN_STATUSES.includes(r.status)));
        setTemplates(active);
        setRunId(ready.find((r) => r.id === initialRunId)?.id ?? ready[0]?.id ?? '');
        setTemplateId(active[0]?.id ?? '');
      } catch (err) {
        if (!cancelled) setProblem(err instanceof Error ? err.message : 'Failed to load');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [initialRunId]);

  const url = useMemo(() => {
    if (!runId || !templateId) return null;
    const q = new URLSearchParams({ templateId: String(templateId) });
    if (banks.startsWith('only:')) q.set('bank', banks.slice(5));
    if (banks.startsWith('except:')) q.set('exceptBank', banks.slice(7));
    if (paymentDate) q.set('paymentDate', paymentDate);
    return `/api/payroll/runs/${runId}/bank-file?${q}`;
  }, [runId, templateId, banks, paymentDate]);

  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    const load = async () => {
      const res = await fetch(`${url}&info=1`).catch(() => null);
      const json = await res?.json().catch(() => null);
      if (cancelled) return;
      setInfo(res?.ok ? json : null);
      setProblem(res?.ok ? null : json?.error ?? 'The bank file could not be prepared');
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [url]);

  const download = useCallback(async () => {
    if (!url) return;
    setBusy(true);
    try {
      await downloadFile(url, 'bank-file.csv');
      toast.success('Bank file downloaded.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Bank file generation failed');
    } finally {
      setBusy(false);
    }
  }, [url, toast]);

  if (loading) return <div className="p-8 text-sm" style={{ color: 'var(--text-secondary)' }}>Loading…</div>;

  const run = runs.find((r) => r.id === runId);
  const bankOptions = [
    { value: '', label: 'All banks' },
    ...(info?.banks ?? []).map((b) => ({ value: `only:${b.bank}`, label: `Only ${b.bank} (${b.count})` })),
    ...(info?.banks ?? []).map((b) => ({ value: `except:${b.bank}`, label: `All except ${b.bank}` })),
  ];
  const empty = info !== null && info.employees === 0;

  return (
    <SectionCard title="Generate File" description="Pick the payroll run and bank template, check who is included, then download the transfer file.">
      {problem && <Alert tone="danger" className="mb-4">{problem}</Alert>}
      {templates.length === 0 && !problem && (
        <Alert tone="warning" className="mb-4">
          No active bank file template. <Link href="/masters/bank-file-templates" className="font-medium underline">Create one here</Link>.
        </Alert>
      )}
      {runs.length === 0 && !problem && <Alert tone="warning" className="mb-4">No approved payroll run yet. Approve a run in Salary Processing first.</Alert>}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div>
          <span className={labelClass} style={labelStyle}>Payroll Run</span>
          <SearchableSelect
            value={runId}
            onChange={(v) => { setRunId(v === '' ? '' : Number(v)); setBanks(''); setInfo(null); }}
            placeholder="Select a run…"
            options={runs.map((r) => ({ value: r.id, label: `${runLabel(r)} (${r.status})` }))}
          />
          <MonthlyRunPeriod run={run} />
        </div>
        <div>
          <span className={labelClass} style={labelStyle}>Bank Template</span>
          <SearchableSelect
            value={templateId}
            onChange={(v) => setTemplateId(v === '' ? '' : Number(v))}
            placeholder="Select a template…"
            options={templates.map((t) => ({ value: t.id, label: `${t.name} (${t.fileFormat})` }))}
          />
        </div>
        <div>
          <span className={labelClass} style={labelStyle}>Employees Banking With</span>
          <SearchableSelect value={banks} onChange={(v) => setBanks(String(v))} placeholder="All banks" options={bankOptions} />
        </div>
        <div>
          <span className={labelClass} style={labelStyle}>Payment Date</span>
          <DateInput value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} className="form-control w-full" />
          <p className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>Filled only if the template has a payment date column.</p>
        </div>
      </div>

      {info && (
        <p className="mt-4 text-sm" style={{ color: 'var(--text-primary)' }}>
          This file has <strong>{info.employees}</strong> employee{info.employees === 1 ? '' : 's'}, total <strong>{rupees(info.totalAmount)}</strong>.
        </p>
      )}
      {info && banks === '' && info.banks.length > 1 && (
        <Alert tone="info" className="mt-3">
          The run pays {info.banks.length} banks ({info.banks.map((b) => `${b.bank} ${b.count}`).join(', ')}). If this template is for one bank only, choose it under Employees Banking With.
        </Alert>
      )}
      {info && info.missing.length > 0 && (
        <Alert tone="warning" className="mt-3">
          <div>
            {info.missing.length} employee{info.missing.length === 1 ? ' is' : 's are'} left out: no account number in Bank Details.{' '}
            <button type="button" className="cursor-pointer font-medium underline" onClick={() => setShowMissing((s) => !s)}>{showMissing ? 'Hide' : 'Show'} names</button>
          </div>
          {showMissing && <div className="mt-1 text-xs">{info.missing.map((m) => `${m.name}${m.employeeCode && m.employeeCode !== '-' ? ` (${m.employeeCode})` : ''}`).join(', ')}</div>}
        </Alert>
      )}
      {notReady.length > 0 && (
        <p className="mt-3 text-xs" style={{ color: 'var(--text-muted)' }}>Not approved yet, so not listed: {notReady.map((r) => `${runLabel(r)} (${r.status})`).join(', ')}.</p>
      )}

      <div className="mt-4 flex justify-end gap-2">
        <PreviewButton size="md" disabled={!url || Boolean(problem) || empty} source={url} title={`Bank File${run ? ` — ${runLabel(run)}` : ''}`} fileName={`bank-file-${runId}.txt`} />
        <Button variant="primary" leftIcon={<Icon name="download" size={16} />} onClick={download} loading={busy} disabled={!url || Boolean(problem) || empty}>
          Download Bank File
        </Button>
      </div>
    </SectionCard>
  );
}
