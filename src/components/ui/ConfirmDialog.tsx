'use client';

import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface ConfirmDialogProps {
  title: string;
  /** Plain text, or a node for a multi-line summary (e.g. what a workflow action will do). */
  message: ReactNode;
  confirmLabel?: string;
  /** Confirm button colour. Defaults to 'danger' (red, for delete-style actions); use 'success' for approvals. */
  tone?: 'danger' | 'success' | 'primary';
  cancelLabel?: string;
  isOpen: boolean;
  onConfirm: () => void;
  onClose: () => void;
  /** 'nested' stacks above an OverlayModal (z-60); default 'base' is unchanged. */
  layer?: 'base' | 'nested';
}

export default function ConfirmDialog({
  title,
  message,
  confirmLabel = 'Delete',
  tone = 'danger',
  cancelLabel = 'Cancel',
  isOpen,
  onConfirm,
  onClose,
  layer = 'base',
}: ConfirmDialogProps) {
  if (!isOpen || typeof document === 'undefined') return null;

  // Rendered at the page root, like OverlayModal and FormModal. Left inside a section card, the card's own
  // stacking context kept the overlay from covering the sections after it (they showed un-dimmed on top).
  return createPortal(
    <div
      className={`fixed inset-0 ${layer === 'nested' ? 'z-[70]' : 'z-50'} flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm`}
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-2xl shadow-2xl"
        style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-main)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4">
          <h2 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
            {title}
          </h2>
          {/* A rich message (lists, inputs) can hold block elements, which a <p> may not. */}
          {typeof message === 'string' ? (
            <p className="mt-2 text-sm" style={{ color: 'var(--text-muted)' }}>
              {message}
            </p>
          ) : (
            <div className="mt-2 text-sm" style={{ color: 'var(--text-muted)' }}>
              {message}
            </div>
          )}
        </div>
        <div
          className="flex justify-end gap-2 border-t px-5 py-3"
          style={{ borderColor: 'var(--border-main)' }}
        >
          <button
            onClick={onClose}
            className="form-btn-cancel cursor-pointer"
          >
            {cancelLabel}
          </button>
          <button
            onClick={() => {
              onConfirm();
              onClose();
            }}
            className="inline-flex min-h-10 cursor-pointer items-center justify-center rounded-xl px-5 py-2 text-sm font-semibold text-white shadow-sm transition hover:opacity-90"
            style={{ backgroundColor: tone === 'success' ? 'var(--color-success)' : tone === 'primary' ? 'var(--primary)' : 'var(--color-danger)' }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
