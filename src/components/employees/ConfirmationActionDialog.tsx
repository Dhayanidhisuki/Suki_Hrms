/**
 * Styled Approve / Reject dialog for the Pending Confirmations queue.
 *
 * Both actions share one layout — tinted header, employee card, a
 * "Confirmation Details" summary, a coloured notice, optional reason
 * (reject only) and a free-text remark — with the tone (green/red) and the
 * copy swapped per `mode`. This is the confirmation step for both actions:
 * nothing is submitted until the user explicitly confirms here.
 */

'use client';

import { useState } from 'react';
import { Button, useToast } from '@/components/ui';
import Icon from '@/components/layout/NavIcons';
import EmployeeAvatar from './EmployeeAvatar';
import { formatDate } from '@/lib/format-date';
import { displayName } from '@/lib/displayName';
import { empId } from '@/lib/employeeId';

export interface ConfirmationTarget {
  id: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  firstName: string;
  lastName: string;
  department: { name: string } | null;
  designation: { name: string } | null;
  profilePhotoPath?: string | null;
  joinDate: string;
  probationEndDate: string;
}

export const REJECT_REASONS = [
  'Performance not satisfactory',
  'Attendance / punctuality issues',
  'Conduct / disciplinary concerns',
  'Role no longer required',
  'Employee opted not to continue',
  'Other',
];

interface Props {
  mode: 'approve' | 'reject';
  target: ConfirmationTarget | null;
  daysOverdue: number;
  onClose: () => void;
  /** Resolves on success; throw to surface an error inside the dialog. */
  onSubmit: (payload: { remarks: string; reason?: string }) => Promise<void>;
}

const TONE = {
  approve: {
    fg: 'var(--color-success)',
    soft: 'var(--color-success-bg)',
    title: 'Confirm Employee',
    question: 'Are you sure you want to confirm this employee?',
    note: (
      <>
        Once approved, the employee&apos;s probation status will be updated to <strong>Confirmed.</strong>
      </>
    ),
    noticeFg: 'var(--color-info)',
    noticeSoft: 'var(--color-info-bg)',
    submit: 'Confirm & Approve',
    busy: 'Approving...',
  },
  reject: {
    fg: 'var(--color-danger)',
    soft: 'var(--color-danger-bg)',
    title: 'Reject Employee Confirmation',
    question: 'Are you sure you want to Reject this employee?',
    note: (
      <>
        This action will mark the employee&apos;s confirmation as <strong>Rejected.</strong>
      </>
    ),
    noticeFg: 'var(--color-danger)',
    noticeSoft: 'var(--color-danger-bg)',
    submit: 'Reject Confirmation',
    busy: 'Rejecting...',
  },
} as const;

export default function ConfirmationActionDialog({ mode, target, daysOverdue, onClose, onSubmit }: Props) {
  const t = TONE[mode];
  const toast = useToast();
  const [remarks, setRemarks] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  // Form state resets per target because the parent keys this component on
  // the target's id (see the confirmation page).

  if (!target) return null;

  const handleSubmit = async () => {
    if (mode === 'reject' && !reason) {
      toast.warning('Please select a reason for rejection.');
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit({ remarks: remarks.trim(), reason: reason || undefined });
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirmation-dialog-title"
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-2xl shadow-2xl"
        style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-main)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5" style={{ backgroundColor: t.soft }}>
          <div className="flex items-center gap-2.5">
            <span
              className="inline-flex h-5 w-5 items-center justify-center rounded-full text-white"
              style={{ backgroundColor: t.fg }}
            >
              <Icon name={mode === 'approve' ? 'check' : 'close'} size={12} strokeWidth={3} />
            </span>
            <h2 id="confirmation-dialog-title" className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
              {t.title}
            </h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-md p-1 hover:opacity-70" style={{ color: 'var(--text-primary)' }}>
            <Icon name="close" size={18} />
          </button>
        </div>

        <div className="space-y-4 px-5 py-4">
          {/* Employee card */}
          <div className="flex items-center gap-3 border-b pb-4" style={{ borderColor: 'var(--border-main)' }}>
            <EmployeeAvatar firstName={target.firstName} lastName={target.lastName} photoPath={target.profilePhotoPath} size={56} />
            <div className="min-w-0">
              <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                {displayName(target)}
              </div>
              <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {empId(target) || '—'}
                {target.department?.name ? ` · ${target.department.name}` : ''}
              </div>
              {target.designation?.name && (
                <span
                  className="mt-1.5 inline-block rounded-md px-2 py-0.5 text-xs font-medium"
                  style={{ backgroundColor: 'var(--color-info-bg)', color: 'var(--color-info)' }}
                >
                  {target.designation.name}
                </span>
              )}
            </div>
          </div>

          {/* Confirmation details */}
          <div className="rounded-xl p-3.5 text-sm" style={{ backgroundColor: 'var(--bg-subtle)' }}>
            <div className="mb-2 flex items-center gap-1.5 font-medium" style={{ color: 'var(--text-primary)' }}>
              <Icon name="document" size={14} />
              Confirmation Details
            </div>
            <dl className="space-y-1.5">
              <DetailRow label="Date of Joining" icon="calendar" value={formatDate(target.joinDate)} />
              <DetailRow label="Probation End Date" icon="calendar" value={formatDate(target.probationEndDate)} />
              <DetailRow
                label="Days Overdue"
                icon="alert-circle"
                value={daysOverdue > 0 ? `${daysOverdue} Days` : 'Due today'}
                valueColor={daysOverdue > 0 ? 'var(--color-danger)' : 'var(--text-primary)'}
                bold
              />
            </dl>
          </div>

          {/* Notice */}
          <div className="flex gap-2.5 rounded-xl p-3.5" style={{ backgroundColor: t.noticeSoft }}>
            <span className="mt-0.5 flex-shrink-0" style={{ color: t.noticeFg }}>
              <Icon name="info" size={16} />
            </span>
            <div>
              <div className="text-sm font-semibold" style={{ color: t.noticeFg }}>
                {t.question}
              </div>
              <div className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                {t.note}
              </div>
            </div>
          </div>

          {/* Reason (reject only) */}
          {mode === 'reject' && (
            <div>
              <label className="mb-1.5 block text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                Reason for Rejection
              </label>
              <div className="relative">
                <select
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="form-control appearance-none pr-8"
                  style={{ color: reason ? 'var(--text-primary)' : 'var(--text-muted)' }}
                >
                  <option value="">Select a reason</option>
                  {REJECT_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
                <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }}>
                  <Icon name="chevron-down" size={14} />
                </span>
              </div>
            </div>
          )}

          {/* Remark */}
          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
              <Icon name="message" size={14} />
              Add a remark (optional)
            </label>
            <textarea
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              rows={3}
              maxLength={500}
              placeholder="Enter your remark here..."
              className="form-control"
            />
          </div>

          {/* Footer */}
          <div className="flex justify-center gap-3 pt-1">
            <Button
              variant="secondary"
              onClick={onClose}
              disabled={submitting}
              style={{ backgroundColor: 'var(--bg-card)', borderColor: t.fg, color: t.fg }}
            >
              Cancel
            </Button>
            <Button variant="primary" onClick={handleSubmit} loading={submitting} style={{ backgroundColor: t.fg }}>
              {submitting ? t.busy : t.submit}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function DetailRow({
  label,
  icon,
  value,
  valueColor,
  bold,
}: {
  label: string;
  icon: 'calendar' | 'alert-circle';
  value: string;
  valueColor?: string;
  bold?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-xs" style={{ color: 'var(--text-muted)' }}>
        {label}
      </dt>
      <dd
        className={`inline-flex items-center gap-1.5 text-xs ${bold ? 'font-semibold' : ''}`}
        style={{ color: valueColor ?? 'var(--text-primary)' }}
      >
        <span style={{ color: valueColor ?? 'var(--text-muted)' }}>
          <Icon name={icon} size={13} />
        </span>
        {value}
      </dd>
    </div>
  );
}
