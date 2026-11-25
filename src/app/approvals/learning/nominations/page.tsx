'use client';

import { useState, useEffect, useMemo, type ReactNode } from 'react';
import { Alert, ApprovalActions, Button, ConfirmDialog, DataTable, KPICard, KPIGrid, PageHeader, StatusBadge, StatusFilterTabs, statusTone } from '@/components/ui';
import type { Column } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import type { FilterDef } from '@/hooks/useTableFilters';
import type { EmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { useApprovalFilters } from '@/components/approvals/useApprovalFilters';
import { useWaitingManagers, WaitingManagerNote } from '@/components/approvals/WaitingManager';
import { empId } from '@/lib/employeeId';

interface Nomination {
  id: number;
  trainingScheduleId: number;
  employeeId: number;
  reason: string | null;
  priority: string;
  status: string;
  createdAt: string;
}

interface Employee { id: number; firstName: string; lastName: string | null; employeeCode: string; oldEmployeeCode: string | null }
interface Schedule { id: number; title: string | null; scheduledDate: string | null; trainingProgram?: { name: string } | null }

// The full queue (limit 200) is fetched once; the tabs filter it with counts.
const NOMINATION_STATUSES = ['PENDING', 'RETURNED', 'APPROVED', 'REJECTED', 'CANCELLED'];
const NOMINATION_TONES = { returned: 'warning', cancelled: 'neutral' } as const;
const getNominationStatus = (r: Nomination) => r.status;

// Department / Designation / Employee Type come from the employee directory.
const nominationOrg = (dir: EmployeeDirectory, r: Nomination) => dir.byId.get(r.employeeId);

export default function NominationApprovalsPage() {
  const [records, setRecords] = useState<Nomination[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [confirm, setConfirm] = useState<{ title: string; message: ReactNode; confirmLabel: string; run: () => Promise<void> } | null>(null);

  const tabs = useStatusTabs(records, getNominationStatus, { statuses: NOMINATION_STATUSES, tones: NOMINATION_TONES, initial: 'PENDING' });

  // Training Program comes from the schedule the nomination is for, so the def follows the loaded schedules.
  const nominationFilters = useMemo<FilterDef<Nomination>[]>(() => {
    const programOf = new Map(schedules.map((s) => [s.id, s.trainingProgram?.name ?? s.title ?? '']));
    return [
      { key: 'program', label: 'Training Programs', get: (r) => programOf.get(r.trainingScheduleId) },
      { key: 'priority', label: 'Priorities', get: (r) => r.priority },
    ];
  }, [schedules]);
  const f = useApprovalFilters(tabs.filtered, nominationOrg, nominationFilters);
  const waiting = useWaitingManagers('TRAINING_NOMINATION', records);

  const empName = (id: number) => {
    const e = employees.find((x) => x.id === id);
    return e ? `${e.firstName} ${e.lastName ?? ''} (${empId(e)})`.trim() : `#${id}`;
  };
  const schedName = (id: number) => {
    const s = schedules.find((x) => x.id === id);
    return s ? `${s.trainingProgram?.name ?? s.title ?? `#${s.id}`} — ${s.scheduledDate ? s.scheduledDate.slice(0, 10) : 'unscheduled'}` : `#${id}`;
  };

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const [nRes, eRes, sRes] = await Promise.all([
          fetch('/api/training-nominations?limit=200'),
          fetch('/api/employees?limit=500'),
          fetch('/api/training-schedules?limit=200'),
        ]);
        const [nJson, eJson, sJson] = await Promise.all([nRes.json(), eRes.json(), sRes.json()]);
        if (!mounted) return;
        setRecords(Array.isArray(nJson) ? nJson : nJson.data ?? []);
        setEmployees(Array.isArray(eJson) ? eJson : eJson.data ?? []);
        setSchedules(Array.isArray(sJson) ? sJson : sJson.data ?? []);
      } catch (err) {
        if (mounted) setError(err instanceof Error ? err.message : 'Failed to load');
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void load();
    return () => { mounted = false; };
  }, [refresh]);

  const act = async (id: number, action: 'APPROVE' | 'REJECT' | 'RETURN' | 'RESUBMIT') => {
    setActing(id);
    setError(null);
    try {
      const res = await fetch(`/api/training-nominations/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? 'Action failed');
      setRefresh((n) => n + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setActing(null);
    }
  };

  const columns: Column<Nomination>[] = [
    { key: 'employeeId', label: 'Employee', render: (r) => empName(r.employeeId) },
    { key: 'trainingScheduleId', label: 'Training', render: (r) => schedName(r.trainingScheduleId) },
    { key: 'reason', label: 'Reason', render: (r) => r.reason ?? '—' },
    { key: 'priority', label: 'Priority' },
    { key: 'createdAt', label: 'Requested', render: (r) => r.createdAt?.slice(0, 10) ?? '—' },
    {
      key: 'status', label: 'Status',
      render: (r) => (
        <div>
          <StatusBadge tone={statusTone(r.status)} dot>{r.status}</StatusBadge>
          <WaitingManagerNote row={waiting.get(r.id)} />
        </div>
      ),
    },
    {
      key: 'actions', label: 'Action',
      render: (r) => r.status === 'PENDING' ? (
        <div className="flex items-center gap-2">
          <ApprovalActions
            onApprove={() => setConfirm({
              title: 'Approve Nomination',
              message: `Approve ${empName(r.employeeId)}'s nomination for ${schedName(r.trainingScheduleId)}?`,
              confirmLabel: 'Approve',
              run: () => act(r.id, 'APPROVE'),
            })}
            onReject={() => setConfirm({
              title: 'Reject Nomination',
              message: `Reject ${empName(r.employeeId)}'s nomination for ${schedName(r.trainingScheduleId)}?`,
              confirmLabel: 'Reject',
              run: () => act(r.id, 'REJECT'),
            })}
            disabled={acting === r.id}
          />
          <Button
            variant="secondary"
            size="xs"
            onClick={() => setConfirm({
              title: 'Return Nomination',
              message: `Return ${empName(r.employeeId)}'s nomination? It goes back to the requester for rework.`,
              confirmLabel: 'Return',
              run: () => act(r.id, 'RETURN'),
            })}
            disabled={acting === r.id}
            style={{ color: 'var(--color-warning)' }}
          >
            Return
          </Button>
        </div>
      ) : r.status === 'RETURNED' ? (
        <Button
          variant="primary"
          size="xs"
          onClick={() => setConfirm({
            title: 'Resubmit Nomination',
            message: `Resubmit ${empName(r.employeeId)}'s nomination for review?`,
            confirmLabel: 'Resubmit',
            run: () => act(r.id, 'RESUBMIT'),
          })}
          disabled={acting === r.id}
        >
          Resubmit
        </Button>
      ) : '—',
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Approvals"
        title="Training Nomination Approvals"
      />

      <KPIGrid columns={3}>
        <KPICard label="Pending" value={records.filter((r) => r.status === 'PENDING').length} tone="warning" />
        <KPICard label="Approved" value={records.filter((r) => r.status === 'APPROVED').length} tone="success" />
        <KPICard label="Rejected" value={records.filter((r) => r.status === 'REJECTED').length} tone="danger" />
      </KPIGrid>

      {error && <Alert tone="danger">{error}</Alert>}

      <div className="flex flex-wrap items-center gap-2">
        <StatusFilterTabs tabs={tabs} className="" />
        {f.controls}
      </div>
      <DataTable
        variant="card"
        columns={columns}
        data={f.filtered}
        loading={loading}
        emptyMessage={f.activeCount > 0 ? 'No nominations match the filters.' : tabs.value ? `No ${tabs.value} nominations.` : 'No nominations in this queue.'}
      />

      <ConfirmDialog
        isOpen={confirm !== null}
        title={confirm?.title ?? ''}
        message={confirm?.message ?? ''}
        confirmLabel={confirm?.confirmLabel ?? 'Confirm'}
        onConfirm={() => { void confirm?.run(); }}
        onClose={() => setConfirm(null)}
      />
    </div>
  );
}
