/**
 * Employees > Separation > No Due Form — the clearance checklist for a
 * separated employee: MANAGER | IT | FINANCE | HR checks, each PENDING →
 * CLEARED with an optional remark (POST /api/employees/[id]/exit/clearance),
 * and the No Due certificate as PDF (GET /api/employees/[id]/exit/no-due-pdf).
 * F&F is gated on all four being cleared, per the exit-interview model.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Button, Checkbox, DataTable, FormModal, PageHeader, PreviewButton, SearchableSelect, SectionCard,
  Spinner, StatusBadge, useToast, type Column,
} from '@/components/ui';
import { formatDate } from '@/lib/format-date';
import { downloadUrl } from '@/lib/downloadUrl';
import { Download } from 'lucide-react';

interface Separation {
  id: number;
  employee: { id: number; oldEmployeeCode: string | null; firstName: string; lastName: string };
  exitDate: string;
  exitType: string;
  clearanceStatus: string;
}

interface Check {
  id: number;
  checkCode: string;
  status: string;
  remark: string | null;
  clearedByUserId: number | null;
  clearedAt: string | null;
}

const CHECK_LABELS: Record<string, string> = {
  MANAGER: 'Manager — work handover complete',
  IT: 'IT — laptop / access / assets returned',
  FINANCE: 'Finance — loans / advances settled',
  HR: 'HR — ID card, documents, exit formalities',
};

export default function NoDueFormPage() {
  const toast = useToast();
  const [separations, setSeparations] = useState<Separation[]>([]);
  const [empId, setEmpId] = useState<number | ''>('');
  const [checks, setChecks] = useState<Check[]>([]);
  const [clearanceStatus, setClearanceStatus] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [remarkTarget, setRemarkTarget] = useState<Check | null>(null);
  const [busy, setBusy] = useState<number | null>(null);

  useEffect(() => {
    fetch('/api/employees/separations')
      .then(async (r) => {
        if (!r.ok) {
          const j = await r.json().catch(() => ({}));
          throw new Error(j.error ?? 'Failed to load separations');
        }
        return r.json();
      })
      .then((j) => setSeparations(j.data ?? []))
      .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to load'));
  }, [toast]);

  const loadChecks = useCallback(async (id: number) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/employees/${id}/exit/clearance`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load clearance');
      setChecks(j.checks ?? j.data ?? []);
      setClearanceStatus(j.clearanceStatus ?? separations.find((s) => s.employee.id === id)?.clearanceStatus ?? 'PENDING');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load clearance');
      setChecks([]);
    } finally {
      setLoading(false);
    }
  }, [toast, separations]);

  useEffect(() => {
    if (empId) void loadChecks(Number(empId));
  }, [empId, loadChecks]);

  async function setStatus(check: Check, status: 'CLEARED' | 'PENDING', remark?: string) {
    setBusy(check.id);
    try {
      const res = await fetch(`/api/employees/${empId}/exit/clearance`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ checkCode: check.checkCode, status, remark }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Update failed');
      setChecks(j.checks ?? j.data ?? []);
      setClearanceStatus(j.clearanceStatus ?? clearanceStatus);
      toast.success(`${CHECK_LABELS[check.checkCode] ?? check.checkCode} marked ${status.toLowerCase()}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setBusy(null);
      setRemarkTarget(null);
    }
  }

  const columns = useMemo<Column<Check>[]>(() => [
    { key: 'checkCode', label: 'Clearance Item', render: (c) => CHECK_LABELS[c.checkCode] ?? c.checkCode },
    {
      key: 'status', label: 'Status',
      render: (c) => <StatusBadge tone={c.status === 'CLEARED' ? 'success' : 'warning'}>{c.status}</StatusBadge>,
    },
    { key: 'clearedAt', label: 'Cleared On', render: (c) => (c.clearedAt ? formatDate(c.clearedAt) : '—') },
    { key: 'remark', label: 'Remark', render: (c) => c.remark ?? '—' },
    {
      key: 'action', label: '',
      render: (c) => (
        <div className="flex items-center gap-2">
          {c.status !== 'CLEARED' ? (
            <Button size="sm" variant="primary" loading={busy === c.id} onClick={() => setRemarkTarget(c)}>Mark Cleared</Button>
          ) : (
            <Button size="sm" variant="secondary" loading={busy === c.id} onClick={() => setStatus(c, 'PENDING')}>Reopen</Button>
          )}
        </div>
      ),
    },
  ], [busy]);

  const selectedSep = separations.find((s) => s.employee.id === empId);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Employees · Separation"
        title="No Due Form"
        description="Clearance checklist for separated employees — all four departments must clear before full & final settlement."
      />

      <SectionCard title="Separated Employee">
        <div className="w-96">
          <div className="mb-1 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Employee</div>
          <SearchableSelect
            options={separations.map((s) => ({
              label: `${s.employee.firstName} ${s.employee.lastName} (${s.employee.oldEmployeeCode ?? '—'}) — ${s.exitType}`,
              value: s.employee.id,
            }))}
            value={empId}
            onChange={(v) => setEmpId(v === '' ? '' : Number(v))}
            placeholder="Select a separated employee…"
          />
        </div>
        {selectedSep && (
          <p className="mt-2 text-xs" style={{ color: 'var(--text-muted)' }}>
            Exit {formatDate(selectedSep.exitDate)} ({selectedSep.exitType}) · overall clearance:{' '}
            <StatusBadge tone={clearanceStatus === 'CLEARED' ? 'success' : 'warning'}>{clearanceStatus || 'PENDING'}</StatusBadge>
          </p>
        )}
      </SectionCard>

      {empId && (
        <SectionCard
          title="Clearance Checks"
          actions={
            checks.length > 0 && (
              // The No Due / Clearance certificate — the company template when uploaded (Admin > Document Templates).
              <div className="flex items-center gap-2">
                <PreviewButton
                  source={`/api/employees/${empId}/exit/no-due-pdf`}
                  title="No Due certificate"
                  fileName={`no-due-${empId}.pdf`}
                />
                <Button size="sm" variant="secondary" onClick={() => downloadUrl(`/api/employees/${empId}/exit/no-due-pdf`)}>
                  <Download className="mr-1 inline h-3.5 w-3.5" />
                  Download No Due (PDF)
                </Button>
              </div>
            )
          }
        >
          {loading ? (
            <div className="flex justify-center py-10"><Spinner /></div>
          ) : (
            <DataTable columns={columns} data={checks} emptyMessage="No clearance checks — record the separation first." />
          )}
        </SectionCard>
      )}

      <FormModal
        isOpen={remarkTarget !== null}
        onClose={() => setRemarkTarget(null)}
        title={`Mark "${CHECK_LABELS[remarkTarget?.checkCode ?? ''] ?? remarkTarget?.checkCode}" Cleared`}
        fields={[{ name: 'remark', label: 'Remark', type: 'textarea', placeholder: 'Optional note (e.g. asset serial returned)' }]}
        onSubmit={async (v) => {
          if (remarkTarget) await setStatus(remarkTarget, 'CLEARED', String(v.remark ?? '') || undefined);
        }}
        submitLabel="Mark Cleared"
      />
    </div>
  );
}
