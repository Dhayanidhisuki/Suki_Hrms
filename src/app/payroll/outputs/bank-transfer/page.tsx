/**
 * Payroll > Outputs > Bank Transfer File — generate the salary bank file for
 * a payroll run using a configured Bank File Template (Masters > Statutory).
 * CSV/TXT/FIXED_WIDTH templates stream as a download; employees missing
 * bank details are excluded by the endpoint (the report flags them).
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { MonthlyRunPeriod, Alert, Button, PageHeader, PreviewButton, SearchableSelect, SectionCard, useToast } from '@/components/ui';
import { downloadUrl } from '@/lib/downloadUrl';
import { fetchAllMaster, type OptionList } from '@/lib/employee-form-fields';

interface Run {
  id: number;
  year: number;
  month: number;
  status: string;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export default function BankTransferPage() {
  const toast = useToast();
  const [runs, setRuns] = useState<Run[]>([]);
  const [templates, setTemplates] = useState<OptionList>([]);
  const [runId, setRunId] = useState<number | ''>('');
  const [templateId, setTemplateId] = useState<number | ''>('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([fetch('/api/payroll/runs').then((r) => (r.ok ? r.json() : { data: [] })), fetchAllMaster('bank-file-templates')])
      .then(([runsJson, tmpls]) => {
        const list: Run[] = (runsJson.data ?? runsJson ?? []).filter((r: Run) => ['CALCULATED', 'APPROVED', 'LOCKED'].includes(r.status));
        setRuns(list);
        setTemplates(tmpls);
        if (list.length) setRunId(list[0].id);
      })
      .catch(() => toast.error('Failed to load payroll runs'));
  }, [toast]);

  const fileUrl = runId ? `/api/payroll/runs/${runId}/bank-file${templateId ? `?templateId=${templateId}` : ''}` : null;

  const download = useCallback(async () => {
    if (!runId) return;
    setBusy(true);
    try {
      const url = `/api/payroll/runs/${runId}/bank-file${templateId ? `?templateId=${templateId}` : ''}`;
      const res = await fetch(url);
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Bank file generation failed');
      }
      if ((res.headers.get('content-type') ?? '').includes('application/json')) {
        // XLSX-style formats return the payload as JSON — show the summary.
        const j = await res.json();
        toast.success(`Generated for ${j.summary?.totalEmployees ?? '?'} employees — ${j.summary?.missingBankDetails ?? 0} missing bank details.`);
        return;
      }
      downloadUrl(url);
      toast.success('Bank file downloaded.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Bank file generation failed');
    } finally {
      setBusy(false);
    }
  }, [runId, templateId, toast]);

  const selectedRun = runs.find((r) => r.id === runId);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Payroll · Outputs"
        title="Bank Transfer File"
        description="Generate the salary credit file for a processed payroll run, in the format your bank template defines."
      />

      <SectionCard title="Generate">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-64">
            <div className="mb-1 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Payroll Run</div>
            <SearchableSelect
              options={runs.map((r) => ({ label: `${MONTHS[r.month - 1]} ${r.year} — ${r.status}`, value: r.id }))}
              value={runId}
              onChange={(v) => setRunId(v === '' ? '' : Number(v))}
              placeholder="Select a run…"
            />
          </div>
          <MonthlyRunPeriod run={runs.find((r) => r.id === Number(runId))} />
          <div className="w-64">
            <div className="mb-1 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Bank Template</div>
            <SearchableSelect
              options={templates.map((t) => ({ label: t.name, value: t.id }))}
              value={templateId}
              onChange={(v) => setTemplateId(v === '' ? '' : Number(v))}
              placeholder="Default template"
            />
          </div>
          <PreviewButton
            size="md"
            disabled={!runId}
            source={fileUrl}
            title={`Bank Transfer File${selectedRun ? ` — ${MONTHS[selectedRun.month - 1]} ${selectedRun.year}` : ''}`}
            fileName={`bank-transfer-${runId}.txt`}
          />
          <Button variant="primary" onClick={download} loading={busy} disabled={!runId}>
            Generate & Download
          </Button>
        </div>

        {templates.length === 0 && (
          <Alert tone="warning" className="mt-4">
            No bank file template is configured — create one under Masters → Statutory → Bank File Templates first.
          </Alert>
        )}
        {selectedRun && (
          <p className="mt-3 text-xs" style={{ color: 'var(--text-muted)' }}>
            Only payable lines (status OK, net salary &gt; 0) are included; employees without bank details are excluded and flagged for follow-up.
          </p>
        )}
      </SectionCard>
    </div>
  );
}
