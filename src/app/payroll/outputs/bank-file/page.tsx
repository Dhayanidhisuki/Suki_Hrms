/**
 * Bank File Generation — select a payroll run and template, download the
 * bank transfer file. Shows missing bank details warning.
 */

'use client';

import { useState, useEffect, useCallback, useRef, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { MonthlyRunPeriod, PageHeader, SectionCard, SearchableSelect, Button, Alert, PreviewButton, useToast } from '@/components/ui';
import Icon from '@/components/layout/NavIcons';
import { downloadUrl } from '@/lib/downloadUrl';

interface BankFileTemplate {
  id: number;
  code: string;
  name: string;
  bankName: string;
  fileFormat: string;
}

interface PayrollRun {
  id: number;
  year: number;
  month: number;
  status: string;
}

export default function BankFilePage() {
  return (
    <Suspense fallback={<div className="text-sm" style={{ color: 'var(--text-secondary)' }}>Loading…</div>}>
      <BankFileContent />
    </Suspense>
  );
}

function BankFileContent() {
  const toast = useToast();
  const searchParams = useSearchParams();
  const runId = searchParams.get('runId');
  const [runs, setRuns] = useState<PayrollRun[]>([]);
  const [templates, setTemplates] = useState<BankFileTemplate[]>([]);
  const [selectedRun, setSelectedRun] = useState(runId ?? '');
  const [selectedTemplate, setSelectedTemplate] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Discards a stale response rather than letting it clobber a later one —
  // React dev-mode's StrictMode double-invoke otherwise fires two real
  // requests on mount. Same fetchSeqRef pattern as Daily Attendance.
  const fetchSeqRef = useRef(0);
  const fetchData = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const [runsRes, templatesRes] = await Promise.all([
        fetch('/api/payroll/runs'),
        fetch('/api/masters/bank-file-templates'),
      ]);
      const runsJson = await runsRes.json().catch(() => null);
      const templatesJson = await templatesRes.json().catch(() => null);
      if (!runsRes.ok) throw new Error(runsJson?.error ?? 'Failed to load payroll runs');
      if (!templatesRes.ok) throw new Error(templatesJson?.error ?? 'Failed to load bank file templates');
      if (seq !== fetchSeqRef.current) return;
      setRuns(runsJson.data ?? []);
      setTemplates(templatesJson.data ?? []);
      if (templatesJson.data?.length > 0 && !selectedTemplate) {
        setSelectedTemplate(String(templatesJson.data[0].id));
      }
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      const message = err instanceof Error ? err.message : 'Failed to load';
      setError(message);
      toast.error(message);
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [selectedTemplate, toast]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const handleDownload = () => {
    if (!selectedRun || !selectedTemplate) return;
    downloadUrl(`/api/payroll/runs/${selectedRun}/bank-file?templateId=${selectedTemplate}`);
  };

  if (loading) {
    return <div className="p-8 text-sm" style={{ color: 'var(--text-secondary)' }}>Loading…</div>;
  }

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Payroll"
        title="Bank File Generation"
        description={
          <>
            Generate a bank transfer file for a payroll run. Configure templates under{' '}
            <Link href="/masters/bank-file-templates" className="underline">Masters {'>'} Bank File Templates</Link>.
          </>
        }
      />

      {error && <Alert tone="danger">{error}</Alert>}

      {!error && templates.length === 0 && (
        <Alert tone="warning">
          No bank file templates configured.{' '}
          <Link href="/masters/bank-file-templates" className="underline font-medium">Create one here</Link>.
        </Alert>
      )}

      <SectionCard title="Generate File" description="Pick the payroll run and bank template, then download the transfer file.">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Payroll Run</label>
            <div className="mt-1">
              <SearchableSelect
                value={selectedRun}
                onChange={(v) => setSelectedRun(String(v))}
                placeholder="Select a run…"
                options={runs.map((r) => ({ value: r.id, label: `${r.year}-${String(r.month).padStart(2, '0')} (${r.status})` }))}
              />
            </div>
            <MonthlyRunPeriod run={runs.find((r) => r.id === Number(selectedRun))} />
          </div>
          <div>
            <label className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Template</label>
            <div className="mt-1">
              <SearchableSelect
                value={selectedTemplate}
                onChange={(v) => setSelectedTemplate(String(v))}
                placeholder="Select a template…"
                options={templates.map((t) => ({ value: t.id, label: `${t.name} (${t.bankName})` }))}
              />
            </div>
          </div>
        </div>

        <div className="mt-4 flex justify-end gap-2">
          <PreviewButton
            size="md"
            disabled={!selectedRun || !selectedTemplate}
            source={`/api/payroll/runs/${selectedRun}/bank-file?templateId=${selectedTemplate}`}
            title="Bank File"
            fileName={`bank-file-${selectedRun}.txt`}
          />
          <Button
            variant="primary"
            leftIcon={<Icon name="download" size={16} />}
            onClick={handleDownload}
            disabled={!selectedRun || !selectedTemplate}
          >
            Download Bank File
          </Button>
        </div>
      </SectionCard>
    </div>
  );
}
