/**
 * Add a follow-up on a candidate, or close one with an outcome. Follow-ups are
 * optional reminders; they never hold up a stage.
 */

'use client';

import { useEffect, useMemo, useState } from 'react';
import { Button, OverlayModal, SearchableSelect, useToast } from '@/components/ui';
import DateInput from '@/components/ui/DateInput';
import { empId } from '@/lib/employeeId';
import { hintStyle, inputClass, inputStyle, labelClass, labelStyle, localDate } from './formStyles';
import CandidateChooser from './CandidateChooser';

const TYPES = ['Call', 'Email', 'WhatsApp', 'Meeting'];

interface Employee { id: number; firstName: string; lastName: string; employeeCode: string; oldEmployeeCode: string | null }

export function AddFollowUpDialog({
  open,
  candidate,
  onClose,
  onSaved,
}: {
  open: boolean;
  /** When set the candidate is fixed; otherwise the dialog asks for one. */
  candidate?: { id: number; fullName: string } | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [saving, setSaving] = useState(false);
  const blank = useMemo(() => ({ candidateId: '', dueDate: localDate(), dueTime: '', type: 'Call', notes: '', assignedToId: '' }), []);
  const [form, setForm] = useState(blank);

  useEffect(() => {
    if (!open) return;
    setForm(blank);
    fetch('/api/employees?limit=500').then((r) => r.json()).then((j) => setEmployees(j?.data ?? [])).catch(() => setEmployees([]));
  }, [open, blank]);

  const save = async () => {
    const candidateId = candidate?.id ?? Number(form.candidateId);
    if (!candidateId) { toast.error('Choose a candidate'); return; }
    if (!form.dueDate) { toast.error('Choose a due date'); return; }
    setSaving(true);
    try {
      const res = await fetch('/api/recruitment/follow-ups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          candidateId,
          dueDate: form.dueDate,
          dueTime: form.dueTime || null,
          type: form.type,
          notes: form.notes.trim() || null,
          assignedToId: form.assignedToId ? Number(form.assignedToId) : null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Could not add the follow-up');
      toast.success('Follow-up added');
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not add the follow-up');
    } finally {
      setSaving(false);
    }
  };

  return (
    <OverlayModal
      open={open}
      title="Add Follow-up"
      subtitle={candidate ? candidate.fullName : 'Optional reminder. It does not hold up any stage.'}
      onClose={onClose}
      size="md"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => void save()} loading={saving}>Add Follow-up</Button>
        </div>
      }
    >
      <div className="space-y-4">
        {!candidate && (
          <div>
            <label className={labelClass} style={labelStyle}>Candidate *</label>
            <CandidateChooser value={form.candidateId} onChange={(id) => setForm({ ...form, candidateId: id })} />
          </div>
        )}
        {(candidate || form.candidateId) && <>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className={labelClass} style={labelStyle}>Due Date *</label>
            <DateInput className={inputClass} style={inputStyle} value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
          </div>
          <div>
            <label className={labelClass} style={labelStyle} htmlFor="fu-time">Time</label>
            <input id="fu-time" type="time" className={inputClass} style={inputStyle} value={form.dueTime} onChange={(e) => setForm({ ...form, dueTime: e.target.value })} />
          </div>
          <div>
            <label className={labelClass} style={labelStyle} htmlFor="fu-type">Type</label>
            <select id="fu-type" className={inputClass} style={inputStyle} value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              {TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
        </div>
        <div>
          <label className={labelClass} style={labelStyle}>Assigned To</label>
          <SearchableSelect value={form.assignedToId} options={employees.map((e) => ({ label: `${empId(e)} — ${e.firstName} ${e.lastName}`, value: e.id }))} onChange={(v) => setForm({ ...form, assignedToId: String(v) })} placeholder="Anyone in HR" />
        </div>
        <div>
          <label className={labelClass} style={labelStyle} htmlFor="fu-notes">Notes</label>
          <textarea id="fu-notes" className={inputClass} style={inputStyle} rows={3} maxLength={1000} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="What needs following up?" />
        </div>
        <p className="text-xs" style={hintStyle}>Shows on the Follow-ups tab on the due date.</p>
        </>}
      </div>
    </OverlayModal>
  );
}
