'use client';

import Icon from '@/components/layout/NavIcons';

interface ApprovalActionsProps {
  onApprove: () => void;
  onReject: () => void;
  approving?: boolean;
  rejecting?: boolean;
  approveLabel?: string;
  disabled?: boolean;
}

/**
 * The row-action pair for an approval queue: a square reject (X) icon button
 * next to a solid square approve (check) icon button. `approveLabel` is the
 * tooltip / screen-reader name. Shared so every approval table (Leave, OT,
 * Comp-Off, …) looks the same instead of each page hand-rolling its own
 * Button pair.
 */
export default function ApprovalActions({ onApprove, onReject, approving, rejecting, approveLabel = 'Approve', disabled }: ApprovalActionsProps) {
  return (
    <div className="inline-flex items-center gap-2">
      <button
        type="button"
        onClick={onReject}
        disabled={disabled || rejecting}
        title="Reject"
        aria-label="Reject"
        className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-opacity hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-50"
        style={{ backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger)' }}
      >
        <Icon name="close" size={16} strokeWidth={2.5} />
      </button>
      <button
        type="button"
        onClick={onApprove}
        disabled={disabled || approving}
        title={approveLabel}
        aria-label={approveLabel}
        className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        style={{ backgroundColor: 'var(--color-success)' }}
      >
        <Icon name="check" size={16} strokeWidth={2.5} />
      </button>
    </div>
  );
}
