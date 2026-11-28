'use client';

import type { MouseEvent, ReactNode } from 'react';
import { Check, Pencil, Trash2, X } from 'lucide-react';

export type RowIconKind = 'edit' | 'delete' | 'approve' | 'reject';

const KINDS: Record<RowIconKind, { icon: ReactNode; color: string; hoverBg: string; word: string }> = {
  edit: { icon: <Pencil size={16} strokeWidth={2} />, color: 'var(--primary)', hoverBg: 'var(--primary-light)', word: 'Edit' },
  delete: { icon: <Trash2 size={16} strokeWidth={2} />, color: 'var(--color-danger)', hoverBg: 'var(--color-danger-bg)', word: 'Delete' },
  approve: { icon: <Check size={16} strokeWidth={2.5} />, color: 'var(--color-success)', hoverBg: 'var(--color-success-bg)', word: 'Approve' },
  reject: { icon: <X size={16} strokeWidth={2.5} />, color: 'var(--color-danger)', hoverBg: 'var(--color-danger-bg)', word: 'Reject' },
};

/**
 * Icon-only table-row action: pencil (Edit), trash (Delete), check (Approve)
 * or X (Reject). The old word stays as the tooltip (`title`) and the screen
 * reader name (`aria-label`) — pass `label` for a more specific one such as
 * "Delete Salary Component" or "Verify".
 */
export default function RowIconButton({
  kind,
  label,
  onClick,
  disabled,
  className = '',
}: {
  kind: RowIconKind;
  label?: string;
  onClick: (e: MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  className?: string;
}) {
  const k = KINDS[kind];
  const text = label ?? k.word;
  return (
    <button
      type="button"
      data-tour-auto="row-action"
      onClick={onClick}
      disabled={disabled}
      title={text}
      aria-label={text}
      className={`inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--row-icon-hover)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent ${className}`}
      style={{ color: k.color, ['--row-icon-hover' as string]: k.hoverBg }}
    >
      {k.icon}
    </button>
  );
}
