'use client';

/**
 * Complete and publish a job opening (docs/RECRUITMENT_AUTO_OPENINGS_PLAN_2026-11-13.md, Chart 1):
 * sub-department, JD from JD Master (the opening takes its title), number of
 * openings, monthly gross with its breakdown, then Publish. Publishing above the
 * room left in the sub-department offers a Headcount Extension (Chart 4).
 */

import { useEffect, useMemo, useState } from 'react';
import { Button, ConfirmDialog, OverlayModal, SearchableSelect, StatusBadge, statusTone, useToast } from '@/components/ui';
import DateInput from '@/components/ui/DateInput';
import SalaryBreakdownEditor from './SalaryBreakdownEditor';
import { useEmployeeTypes } from './useEmployeeTypes';

interface Opening {
  id: number;
  jobCode: string | null;
  title: string;
  status: string;
  source: string;
  vacancies: number;
  departmentId: number | null;
  designationId: number | null;
  subDepartmentId: number | null;
  jdId: number | null;
  employmentType: string | null;
  closingDate: string | null;
  monthlyGross: string | number | null;
  department: { id: number; name: string } | null;
  designation: { id: number; name: string } | null;
  subDepartment: { id: number; name: string; sanctionedHeadcount: number | null } | null;
  _count?: { candidates: number };
}
interface Jd { id: number; jdCode: string; title: string; departmentId: number; designationId: number; subDepartmentId: number | null; designation?: { name: string } }
interface SubDept { id: number; name: string; sanctionedHeadcount: number | null; currentHeadcount: number; inHiring: number; vacant: number }
interface ExtensionAsk { extendBy: number; vacancy: { sanctioned: number; active: number; inHiring: number; room: number } }

const labelClass = 'mb-1 block text-xs font-medium';

export default function OpeningEditorModal({ openingId, onClose, onSaved }: { openingId: number; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const employeeTypes = useEmployeeTypes();
  const [opening, setOpening] = useState<Opening | null>(null);
  const [subDepts, setSubDepts] = useState<SubDept[]>([]);
  const [jds, setJds] = useState<Jd[]>([]);
  const [vacancies, setVacancies] = useState('1');
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<ExtensionAsk | null>(null);
  const [reason, setReason] = useState('');
  const [confirmCancel, setConfirmCancel] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch(`/api/recruitment/job-postings/${openingId}`)
      .then(async (res) => ({ ok: res.ok, json: await res.json().catch(() => ({})) }))
      .then(({ ok, json }) => {
        if (!alive) return;
        if (!ok) {
          toast.error(json.error ?? 'Could not load the opening');
          return;
        }
        setOpening(json);
        setVacancies(String(json.vacancies ?? 1));
      })
      .catch(() => alive && toast.error('Could not load the opening'));
    fetch('/api/masters/jd-master?status=Active&limit=100')
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j: { data?: Jd[] }) => alive && setJds(j.data ?? []))
      .catch(() => alive && setJds([]));
    return () => {
      alive = false;
    };
  }, [openingId, toast]);

  useEffect(() => {
    if (!opening?.departmentId) return;
    fetch(`/api/masters/sub-departments?departmentId=${opening.departmentId}&limit=100&status=active`)
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j: { data?: SubDept[] }) => setSubDepts(j.data ?? []))
      .catch(() => setSubDepts([]));
  }, [opening?.departmentId]);

  // JDs for this opening: the sub-department's own first, then the department's general ones.
  const jdOptions = useMemo(() => {
    if (!opening) return [];
    const inDept = jds.filter((j) => j.departmentId === opening.departmentId);
    const list = opening.subDepartmentId ? inDept.filter((j) => j.subDepartmentId === opening.subDepartmentId || j.subDepartmentId == null) : inDept;
    return list.map((j) => ({ value: j.id, label: `${j.jdCode} — ${j.title}${j.designation ? ` (${j.designation.name})` : ''}` }));
  }, [jds, opening]);

  const patch = async (body: Record<string, unknown>) => {
    const res = await fetch(`/api/recruitment/job-postings/${openingId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(json.error ?? 'Could not save');
      return false;
    }
    setOpening((o) => (o ? { ...o, ...json } : json));
    onSaved();
    return true;
  };

  const publish = async () => {
    const n = Number(vacancies);
    if (opening && n !== opening.vacancies && !(await patch({ vacancies: n }))) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/recruitment/job-postings/${openingId}/publish`, { method: 'POST' });
      const json = await res.json().catch(() => ({}));
      if (res.status === 409 && json.needExtension) {
        setReason('');
        setAsk({ extendBy: json.extendBy, vacancy: json.vacancy });
        return;
      }
      if (!res.ok) throw new Error(json.error ?? 'Could not publish');
      toast.success(`Published — ${json.title}`);
      onSaved();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not publish');
    } finally {
      setBusy(false);
    }
  };

  const extend = async () => {
    if (!opening?.subDepartmentId || !ask) return;
    setBusy(true);
    try {
      const res = await fetch('/api/recruitment/headcount-extensions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subDepartmentId: opening.subDepartmentId, extendBy: ask.extendBy, reason: reason || null, jobPostingId: opening.id }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Could not raise the extension');
      setAsk(null);
      if (json.request?.status === 'approved') {
        // No approval needed: the server has raised the headcount and already published a ready
        // opening. Publish here only if it is still a draft.
        const now = await fetch(`/api/recruitment/job-postings/${openingId}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
        if (now?.status === 'Open') {
          toast.success(`Headcount raised by ${ask.extendBy} — no approval needed. Published — ${now.title}`);
          onSaved();
          onClose();
        } else {
          toast.success(`Headcount raised by ${ask.extendBy} — no approval needed.`);
          await publish();
        }
      } else {
        toast.success('Headcount extension sent for approval. The opening is published once it is approved.');
        onSaved();
        onClose();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not raise the extension');
    } finally {
      setBusy(false);
    }
  };

  const editable = opening && ['Draft', 'OnHold', 'Open', 'Pending'].includes(opening.status);
  const canPublish = opening && (opening.status === 'Draft' || opening.status === 'OnHold');
  // HR's decision on a draft, an On Hold replacement or an open opening that is no longer needed.
  const canCancel = opening && ['Draft', 'OnHold', 'Open', 'Pending'].includes(opening.status);

  const cancelOpening = async () => {
    setConfirmCancel(false);
    const res = await fetch(`/api/recruitment/job-postings/${openingId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'Cancelled' }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(json.error ?? 'Could not cancel the opening');
      return;
    }
    toast.success(`${opening?.jobCode ?? 'Opening'} cancelled`);
    onSaved();
    onClose();
  };
  const sub = subDepts.find((s) => s.id === opening?.subDepartmentId);

  return (
    <OverlayModal
      open
      size="lg"
      title={opening ? `${opening.jobCode ?? 'Job opening'} — ${opening.title}` : 'Job opening'}
      onClose={onClose}
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {canPublish ? 'Needs an Active JD and a monthly gross to publish.' : ''}
          </span>
          <div className="flex gap-2">
            {canCancel && (
              <Button type="button" variant="danger" onClick={() => setConfirmCancel(true)}>
                Cancel opening
              </Button>
            )}
            <Button type="button" onClick={onClose}>Close</Button>
            {canPublish && (
              <Button type="button" variant="primary" loading={busy} onClick={() => void publish()}>
                Publish
              </Button>
            )}
          </div>
        </div>
      }
    >
      {!opening ? (
        <p className="py-6 text-sm" style={{ color: 'var(--text-muted)' }}>Loading…</p>
      ) : (
        <div className="space-y-5 pb-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <StatusBadge tone={statusTone(opening.status)} dot>{opening.status === 'OnHold' ? 'On Hold' : opening.status}</StatusBadge>
            {opening.source !== 'Manual' && <StatusBadge tone="accent">{opening.source === 'Replacement' ? 'Replacement' : 'Auto'}</StatusBadge>}
            <span style={{ color: 'var(--text-secondary)' }}>
              {opening.department?.name ?? '—'}
              {opening.designation ? ` · ${opening.designation.name}` : ''}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>Sub Department</label>
              <SearchableSelect
                value={opening.subDepartmentId ?? ''}
                disabled={!editable}
                options={[{ label: 'None (not counted against headcount)', value: '' }, ...subDepts.map((s) => ({ value: s.id, label: s.name }))]}
                onChange={(v) => void patch({ subDepartmentId: v === '' ? null : Number(v) })}
                placeholder="Select sub department"
              />
              {sub && (
                <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                  Sanctioned {sub.sanctionedHeadcount ?? '—'} · Filled {sub.currentHeadcount} · In hiring {sub.inHiring} · Vacant {sub.vacant}
                </p>
              )}
            </div>
            <div>
              <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>
                Job Description <span style={{ color: 'var(--color-danger)' }}>*</span>
              </label>
              <SearchableSelect
                value={opening.jdId ?? ''}
                disabled={!editable}
                options={[{ label: 'Select a JD', value: '' }, ...jdOptions]}
                onChange={(v) => {
                  if (v !== '') void patch({ jdId: Number(v) });
                }}
                placeholder="Search Active JDs"
              />
              <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>The opening takes the JD&apos;s title and designation.</p>
            </div>
            <div>
              <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>Number of Openings</label>
              <input
                type="number"
                min={1}
                disabled={!editable}
                className="form-control"
                value={vacancies}
                onChange={(e) => setVacancies(e.target.value)}
                onBlur={() => {
                  const n = Number(vacancies);
                  if (n >= 1 && n !== opening.vacancies) void patch({ vacancies: n });
                }}
              />
            </div>
            <div>
              <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>Employee Type</label>
              <SearchableSelect
                value={opening.employmentType ?? ''}
                disabled={!editable}
                options={employeeTypes}
                onChange={(v) => void patch({ employmentType: v === '' ? null : String(v) })}
                placeholder="Select employee type"
              />
            </div>
            <div>
              <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>Closing Date</label>
              <DateInput
                className="form-control"
                disabled={!editable}
                value={opening.closingDate ? opening.closingDate.slice(0, 10) : ''}
                onChange={(e) => void patch({ closingDate: e.target.value || null })}
              />
            </div>
          </div>

          <div>
            <h3 className="mb-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Salary</h3>
            <p className="mb-2 text-xs" style={{ color: 'var(--text-muted)' }}>
              Each applicant gets their own copy of this salary when added. Negotiation changes only that applicant&apos;s copy — never this opening.
            </p>
            <SalaryBreakdownEditor endpoint={`/api/recruitment/job-postings/${opening.id}/salary`} readOnly={!editable} onChange={() => onSaved()} />
          </div>
        </div>
      )}

      {ask && opening && (
        <OverlayModal
          open
          title="No room left in this sub-department"
          onClose={() => setAsk(null)}
          footer={
            <div className="flex w-full justify-end gap-2">
              <Button type="button" onClick={() => setAsk(null)}>Cancel</Button>
              <Button type="button" variant="primary" loading={busy} onClick={() => void extend()}>
                Extend headcount by {ask.extendBy}
              </Button>
            </div>
          }
        >
          <div className="space-y-3 pb-2 text-sm">
            <p style={{ color: 'var(--text-secondary)' }}>
              {opening.subDepartment?.name ?? 'This sub-department'}: Sanctioned <strong>{ask.vacancy.sanctioned}</strong> · Filled{' '}
              <strong>{ask.vacancy.active}</strong> · In hiring elsewhere <strong>{ask.vacancy.inHiring}</strong> — room for{' '}
              <strong>{ask.vacancy.room}</strong>, this opening asks for <strong>{Number(vacancies)}</strong>.
            </p>
            <p style={{ color: 'var(--text-secondary)' }}>
              Extend the sanctioned headcount by <strong>{ask.extendBy}</strong>? The department&apos;s headcount goes up too. If Headcount Extension is connected on Masters →
              Approval Chain it waits for approval; otherwise it applies now.
            </p>
            <div>
              <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>Reason</label>
              <textarea className="form-control" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why more people are needed" />
            </div>
          </div>
        </OverlayModal>
      )}
      <ConfirmDialog
        isOpen={confirmCancel}
        title="Cancel this job opening?"
        message={`${opening?.jobCode ?? 'This opening'} will move to Cancelled and stop holding places in the sub-department. Applicants already on it stay on record.`}
        confirmLabel="Cancel opening"
        onConfirm={() => void cancelOpening()}
        onClose={() => setConfirmCancel(false)}
      />
    </OverlayModal>
  );
}
