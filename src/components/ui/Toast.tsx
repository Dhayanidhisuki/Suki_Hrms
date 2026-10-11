'use client';

import { createContext, useCallback, useContext, useMemo, useRef, useState, ReactNode } from 'react';

export type ToastTone = 'success' | 'warning' | 'danger' | 'info';

interface ToastItem {
  id: number;
  tone: ToastTone;
  message: string;
  body?: string;
  action?: { label: string; onClick: () => void };
}

export interface ToastOptions {
  /** Secondary line under the title (notification body, extra detail). */
  body?: string;
  /** Action button — e.g. { label: 'View', onClick: openTheThing }. */
  action?: { label: string; onClick: () => void };
}

export interface ToastApi {
  success: (message: string, opts?: ToastOptions) => void;
  error: (message: string, opts?: ToastOptions) => void;
  warning: (message: string, opts?: ToastOptions) => void;
  info: (message: string, opts?: ToastOptions) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

const DEFAULT_DURATION = 4500;
const ERROR_DURATION = 6000;

// Toasts float over arbitrary page content (including the fixed topbar), so
// they use an opaque tint mixed onto the card surface instead of the shared
// `--color-*-bg` tokens — those are translucent in dark mode (by design, for
// badges sitting inside a card) and let whatever's underneath bleed through
// when the toast overlaps something like the topbar user menu.
const tones: Record<ToastTone, { bg: string; fg: string; icon: ReactNode }> = {
  success: {
    bg: 'color-mix(in srgb, var(--color-success) 16%, var(--bg-card))',
    fg: 'var(--color-success)',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.75" strokeLinecap="round" strokeLinejoin="round">
        <path d="M20 6 9 17l-5-5" />
      </svg>
    ),
  },
  warning: {
    bg: 'color-mix(in srgb, var(--color-warning) 16%, var(--bg-card))',
    fg: 'var(--color-warning)',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.75" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 9v4M12 17h.01" />
        <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
      </svg>
    ),
  },
  danger: {
    bg: 'color-mix(in srgb, var(--color-danger) 16%, var(--bg-card))',
    fg: 'var(--color-danger)',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.75" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" />
        <path d="m15 9-6 6M9 9l6 6" />
      </svg>
    ),
  },
  info: {
    bg: 'color-mix(in srgb, var(--color-info) 16%, var(--bg-card))',
    fg: 'var(--color-info)',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.75" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" />
        <path d="M12 16v-4M12 8h.01" />
      </svg>
    ),
  },
};

/** Toast API for the nearest ToastProvider. Throws if used outside one. */
export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within a ToastProvider');
  return ctx;
}

interface ToastProviderProps {
  children: ReactNode;
}

/** Theme-aware toast stack (top-right). Wrap a subtree to give it useToast(). */
export default function ToastProvider({ children }: ToastProviderProps) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(0);

  const dismiss = useCallback((id: number) => {
    setItems((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const push = useCallback(
    (tone: ToastTone, message: string, opts?: ToastOptions) => {
      const id = ++nextId.current;
      setItems((prev) => [...prev, { id, tone, message, body: opts?.body, action: opts?.action }]);
      // A toast with a button is a call to act on — give the reader longer.
      const duration = opts?.action ? 10_000 : tone === 'danger' ? ERROR_DURATION : DEFAULT_DURATION;
      setTimeout(() => dismiss(id), duration);
    },
    [dismiss],
  );

  const api = useMemo<ToastApi>(
    () => ({
      success: (m, o) => push('success', m, o),
      error: (m, o) => push('danger', m, o),
      warning: (m, o) => push('warning', m, o),
      info: (m, o) => push('info', m, o),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed top-4 right-4 z-[100] flex w-96 max-w-[calc(100vw-2rem)] flex-col gap-2.5"
      >
        <style>{`@keyframes toast-in { from { opacity: 0; transform: translateX(16px) scale(0.98); } to { opacity: 1; transform: translateX(0) scale(1); } }`}</style>
        {items.map((t) => {
          const tone = tones[t.tone];
          const rich = !!t.body || !!t.action;
          return (
            <div
              key={t.id}
              role={t.tone === 'danger' ? 'alert' : 'status'}
              className={`pointer-events-auto flex gap-3 rounded-2xl px-4 py-3.5 shadow-lg ${rich ? 'items-start' : 'items-center'}`}
              style={{
                backgroundColor: tone.bg,
                animation: 'toast-in 0.2s ease-out',
              }}
            >
              <span
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
                style={{ backgroundColor: tone.fg }}
              >
                {tone.icon}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[15px] font-semibold" style={{ color: tone.fg }}>
                  {t.message}
                </div>
                {t.body && (
                  <div className="mt-0.5 line-clamp-2 text-xs leading-snug" style={{ color: 'var(--text-secondary)' }}>
                    {t.body}
                  </div>
                )}
                {t.action && (
                  <div className="mt-2 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => dismiss(t.id)}
                      className="rounded-lg border px-2.5 py-1 text-xs font-semibold transition hover:bg-[color:var(--bg-hover)]"
                      style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)', backgroundColor: 'var(--bg-card)' }}
                    >
                      Dismiss
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        dismiss(t.id);
                        t.action!.onClick();
                      }}
                      className="rounded-lg px-2.5 py-1 text-xs font-bold text-white transition hover:opacity-90"
                      style={{ backgroundColor: tone.fg }}
                    >
                      {t.action.label}
                    </button>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                aria-label="Dismiss"
                className="shrink-0 rounded-full p-1 transition hover:opacity-70"
                style={{ color: tone.fg }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
