/**
 * Shared look for the sign-in forms (/login, /forgot-password,
 * /reset-password): colours, field/button classes and the centred
 * logo-tile header. Pure styling — no auth logic lives here.
 */

'use client';

import { SukiHrmsWordmark } from '@/components/ui/SukiHrmsWordmark';

export const AUTH_INK = '#0f172a';
export const AUTH_MUTED = '#64748b';
export const AUTH_LINK = '#0284c7';

export const authField =
  'suki-auth-field flex h-11 w-full items-center gap-2.5 rounded-xl border border-gray-200 bg-white px-2.5 transition';
export const authInput = 'w-full bg-transparent text-sm outline-none placeholder:text-gray-400';

export const authPrimary = {
  className:
    'h-11 w-full rounded-xl text-sm font-semibold text-white transition hover:brightness-105 disabled:opacity-60',
  style: {
    background: 'linear-gradient(135deg,#0ea5e9 0%,#0369a1 100%)',
    boxShadow: '0 8px 20px rgba(3,105,161,0.25)',
  } as React.CSSProperties,
};

export const authSecondary =
  'flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white text-sm font-semibold transition hover:bg-gray-50';

export function AuthHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="flex flex-col items-center text-center">
      <div
        className="flex h-11 w-11 items-center justify-center rounded-xl"
        style={{ background: 'linear-gradient(135deg,#0ea5e9 0%,#0369a1 100%)', boxShadow: '0 8px 20px rgba(3,105,161,0.25)' }}
      >
        <SukiHrmsWordmark variant="mark" accent="#ffffff" className="h-5 w-auto" />
      </div>
      <h1 className="mt-5 text-[20px] font-bold tracking-tight" style={{ color: AUTH_INK }}>
        {title}
      </h1>
      <p className="mt-1 text-xs" style={{ color: AUTH_MUTED }}>
        {subtitle}
      </p>
    </div>
  );
}

/* ── field icon tile + icons shared by the forms ── */
export function IconTile({ children }: { children: React.ReactNode }) {
  return (
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gray-50" style={{ color: '#64748b' }}>
      {children}
    </span>
  );
}
export function MailIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <rect x="2" y="4" width="20" height="16" rx="2"/><path d="m2 7 10 7 10-7"/>
    </svg>
  );
}
export function LockIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>
    </svg>
  );
}
