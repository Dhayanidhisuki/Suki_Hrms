'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, ReactNode } from 'react';
import Link from 'next/link';

export type ToastTone = 'success' | 'warning' | 'danger' | 'info';

interface ToastItem {
  id: number;
  tone: ToastTone;
  message: string;
  body?: string;
  action?: { label: string; onClick: () => void };
  /** Inbox notification — grouped into the Notifications panel under the topbar. */
  notification: boolean;
  /** Stagger for cards that arrive together (ms). */
  delay: number;
  duration: number;
  leaving: boolean;
}

export interface ToastOptions {
  /** Secondary line under the title (notification body, extra detail). */
  body?: string;
  /** Action button — e.g. { label: 'View', onClick: openTheThing }. */
  action?: { label: string; onClick: () => void };
  /**
   * An inbox notification (the bell's pop-ups). These are grouped into one
   * Notifications panel at the top right instead of floating on their own.
   */
  notification?: boolean;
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
/** Matches the slide-out / collapse in globals.css (.notif-card-out, .notif-collapse). */
const LEAVE_MS = 320;
/** Pushes closer together than this count as one batch and are staggered. */
const BATCH_WINDOW_MS = 150;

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

const CloseIcon = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
    <path d="M18 6 6 18M6 6l12 12" />
  </svg>
);

/**
 * Theme-aware toasts. Inbox notifications are grouped into a Notifications
 * panel at the top right (cards slide in staggered, slide out and collapse on
 * dismiss); plain feedback toasts rise from the bottom right with a countdown bar.
 */
export default function ToastProvider({ children }: ToastProviderProps) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(0);
  const batchRef = useRef({ at: 0, n: 0 });
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const map = timers.current;
    return () => map.forEach((t) => clearTimeout(t));
  }, []);

  /** Play the leave animation, then drop the item. */
  const dismiss = useCallback((id: number) => {
    const auto = timers.current.get(id);
    if (auto) clearTimeout(auto);
    timers.current.delete(id);
    setItems((prev) => (prev.some((t) => t.id === id && !t.leaving) ? prev.map((t) => (t.id === id ? { ...t, leaving: true } : t)) : prev));
    setTimeout(() => setItems((prev) => prev.filter((t) => t.id !== id)), LEAVE_MS);
  }, []);

  const push = useCallback(
    (tone: ToastTone, message: string, opts?: ToastOptions) => {
      const id = ++nextId.current;
      const now = Date.now();
      const batch = batchRef.current;
      batch.n = now - batch.at < BATCH_WINDOW_MS ? batch.n + 1 : 0;
      batch.at = now;
      // A toast with a button is a call to act on — give the reader longer.
      const duration = opts?.action ? 10_000 : tone === 'danger' ? ERROR_DURATION : DEFAULT_DURATION;
      const delay = Math.min(batch.n, 8) * 40;
      setItems((prev) => [
        ...prev,
        { id, tone, message, body: opts?.body, action: opts?.action, notification: !!opts?.notification, delay, duration, leaving: false },
      ]);
      timers.current.set(id, setTimeout(() => dismiss(id), duration + delay));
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

  const notifications = items.filter((t) => t.notification);
  const pending = notifications.filter((t) => !t.leaving);
  const feedback = items.filter((t) => !t.notification);

  /** Clear all: cards leave one after another, top first. */
  const clearAll = () => pending.forEach((t, i) => setTimeout(() => dismiss(t.id), i * 40));
  /** Close: everything goes at once and the panel folds away. */
  const closePanel = () => pending.forEach((t) => dismiss(t.id));

  return (
    <ToastContext.Provider value={api}>
      {children}

      {/* Inbox notifications — one panel under the topbar, right-aligned. */}
      {notifications.length > 0 && (
        <section
          aria-label="Notifications"
          aria-live="polite"
          className={`fixed right-4 top-[4.75rem] z-[100] flex max-h-[calc(100vh-6rem)] w-[400px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border ${pending.length === 0 ? 'notif-panel-out' : 'notif-panel-in'}`}
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'color-mix(in srgb, var(--primary) 18%, var(--border-main))',
            boxShadow: '0 12px 36px -4px rgba(15, 23, 42, 0.16), 0 4px 12px -2px rgba(15, 23, 42, 0.08)',
          }}
        >
          <header
            className="flex shrink-0 items-center justify-between gap-2 border-b px-4 py-3"
            style={{
              borderColor: 'color-mix(in srgb, var(--primary) 14%, var(--border-main))',
              background: 'linear-gradient(90deg, color-mix(in srgb, var(--primary) 8%, var(--bg-card)), var(--bg-card))',
            }}
          >
            <div className="flex min-w-0 items-center gap-2">
              <span className="notif-dot-pulse h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: 'var(--primary)' }} />
              <h3 className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-primary)' }}>Notifications</h3>
              <span className="rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}>
                {pending.length} Pending
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button type="button" onClick={clearAll} className="px-1 text-[11px] font-semibold transition hover:opacity-75" style={{ color: 'var(--primary)' }}>
                Clear all
              </button>
              <button
                type="button"
                onClick={closePanel}
                aria-label="Close notifications"
                className="grid h-6 w-6 place-items-center rounded-md transition hover:bg-[color:var(--bg-hover)]"
                style={{ color: 'var(--text-muted)' }}
              >
                <CloseIcon size={14} />
              </button>
            </div>
          </header>

          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-3">
            {notifications.map((t) => {
              const tone = tones[t.tone];
              return (
                <div key={t.id} className="notif-collapse mb-2.5 last:mb-0" data-leaving={t.leaving}>
                  <div>
                    <div
                      role={t.tone === 'danger' ? 'alert' : 'status'}
                      className={`relative rounded-xl border p-3 transition-shadow hover:shadow-md ${t.leaving ? 'notif-card-out' : 'notif-card-in'}`}
                      style={{
                        backgroundColor: tone.bg,
                        borderColor: `color-mix(in srgb, ${tone.fg} 22%, var(--border-main))`,
                        animationDelay: t.leaving ? undefined : `${t.delay}ms`,
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => dismiss(t.id)}
                        aria-label="Dismiss"
                        className="absolute right-2.5 top-2.5 rounded-md p-1 transition hover:opacity-70"
                        style={{ color: tone.fg }}
                      >
                        <CloseIcon size={14} />
                      </button>
                      <div className="flex items-start gap-2.5 pr-6">
                        <span
                          className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full [&>svg]:h-3.5 [&>svg]:w-3.5"
                          style={{ backgroundColor: tone.fg, boxShadow: `0 2px 6px color-mix(in srgb, ${tone.fg} 35%, transparent)` }}
                        >
                          {tone.icon}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="text-[13px] font-bold leading-snug" style={{ color: tone.fg }}>{t.message}</div>
                          {t.body && (
                            <div className="mt-1 line-clamp-2 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{t.body}</div>
                          )}
                          {t.action && (
                            <div className="mt-2.5 flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => dismiss(t.id)}
                                className="rounded-md border px-3 py-1 text-[11px] font-semibold transition hover:bg-[color:var(--bg-hover)] active:scale-95"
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
                                className="rounded-md px-3 py-1 text-[11px] font-bold text-white transition hover:opacity-90 active:scale-95"
                                style={{ backgroundColor: tone.fg }}
                              >
                                {t.action.label}
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <footer
            className="flex shrink-0 items-center justify-between border-t px-3 py-2.5 text-[11px]"
            style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
          >
            <span>New since you opened this page</span>
            <Link href="/notifications" onClick={closePanel} className="font-semibold hover:underline" style={{ color: 'var(--primary)' }}>
              View all notifications
            </Link>
          </footer>
        </section>
      )}

      {/* Feedback toasts — rise from the bottom right, with a countdown bar. */}
      <div aria-live="polite" className="pointer-events-none fixed bottom-6 right-6 z-[100] flex w-96 max-w-[calc(100vw-2rem)] flex-col gap-2.5">
        {feedback.map((t) => {
          const tone = tones[t.tone];
          const rich = !!t.body || !!t.action;
          return (
            <div
              key={t.id}
              role={t.tone === 'danger' ? 'alert' : 'status'}
              className={`pointer-events-auto relative overflow-hidden rounded-2xl shadow-lg ${t.leaving ? 'notif-toast-down' : 'notif-toast-up'}`}
              style={{ backgroundColor: tone.bg }}
            >
              <div className={`flex gap-3 px-4 py-3.5 ${rich ? 'items-start' : 'items-center'}`}>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full" style={{ backgroundColor: tone.fg }}>
                  {tone.icon}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[15px] font-semibold" style={{ color: tone.fg }}>{t.message}</div>
                  {t.body && (
                    <div className="mt-0.5 line-clamp-2 text-xs leading-snug" style={{ color: 'var(--text-secondary)' }}>{t.body}</div>
                  )}
                  {t.action && (
                    <div className="mt-2 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => dismiss(t.id)}
                        className="rounded-lg border px-2.5 py-1 text-xs font-semibold transition hover:bg-[color:var(--bg-hover)] active:scale-95"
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
                        className="rounded-lg px-2.5 py-1 text-xs font-bold text-white transition hover:opacity-90 active:scale-95"
                        style={{ backgroundColor: tone.fg }}
                      >
                        {t.action.label}
                      </button>
                    </div>
                  )}
                </div>
                <button type="button" onClick={() => dismiss(t.id)} aria-label="Dismiss" className="shrink-0 rounded-full p-1 transition hover:opacity-70" style={{ color: tone.fg }}>
                  <CloseIcon />
                </button>
              </div>
              <div className="absolute inset-x-0 bottom-0 h-0.5" style={{ backgroundColor: `color-mix(in srgb, ${tone.fg} 15%, transparent)` }}>
                <div
                  className="notif-progress h-full"
                  style={{ backgroundColor: tone.fg, animationDuration: `${t.duration}ms`, animationPlayState: t.leaving ? 'paused' : undefined }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
