"use client";

import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";

export type DrawerProps = {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  /** Footer actions — sticky at bottom of panel */
  footer?: ReactNode;
  /** Panel width, default sm */
  width?: "sm" | "md" | "lg";
};

const WIDTH: Record<NonNullable<DrawerProps["width"]>, string> = {
  sm: "max-w-sm",
  md: "max-w-md",
  lg: "max-w-lg",
};

/**
 * Right-side slide-over panel. For quick, in-context views (e.g. the Topbar
 * "Profile" shortcut) that don't warrant leaving the current page.
 */
export function Drawer({ open, title, subtitle, onClose, children, footer, width = "sm" }: DrawerProps) {
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[80] flex justify-end" role="presentation">
      <button
        type="button"
        aria-label="Close panel"
        className="absolute inset-0 bg-slate-900/40"
        onClick={onClose}
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="drawer-title"
        className={`relative flex h-full w-full ${WIDTH[width]} animate-slide-in-right flex-col overflow-hidden bg-[var(--bg-card)] shadow-[-8px_0_30px_-10px_rgba(15,23,42,0.35)]`}
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-[var(--border-main)] px-6 py-5">
          <div className="min-w-0">
            <h2 id="drawer-title" className="text-lg font-bold tracking-tight text-[var(--text-primary)]">
              {title}
            </h2>
            {subtitle ? <p className="mt-1 text-sm text-[var(--text-muted)]">{subtitle}</p> : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            title="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>

        {footer ? (
          <div className="shrink-0 border-t border-[var(--border-main)] bg-[var(--bg-subtle)]/80 px-6 py-4">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}
