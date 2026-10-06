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
 * The row-action pair for an approval queue: a square reject icon button
 * next to a solid "Approve" pill. Shared so every approval table (Leave, OT,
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
        <Icon name="close" size={15} strokeWidth={2.5} />
      </button>
      <button
        type="button"
        onClick={onApprove}
        disabled={disabled || approving}
        className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        style={{ backgroundColor: 'var(--color-success)' }}
      >
        <Icon name="check" size={14} strokeWidth={2.5} />
        {approveLabel}
      </button>
    </div>
  );
}
