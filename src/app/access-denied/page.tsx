/**
 * /access-denied — where proxy.ts sends a signed-in user who opens a page
 * their role (Admin › Roles) does not allow, e.g. an employee typing
 * /masters/... into the address bar. Shown instead of a silent redirect so
 * URL tampering is visible and explained.
 */

import Link from 'next/link';

export default async function AccessDeniedPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const { from } = await searchParams;
  // Only echo a same-site path, never a full URL.
  const page = typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') ? from.slice(0, 120) : null;
  return (
    <main className="flex min-h-screen items-center justify-center bg-[var(--bg-app)] px-4">
      <section className="w-full max-w-md rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-8 text-center shadow-sm">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-600 dark:bg-rose-950/40">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="4" y="11" width="16" height="10" rx="2" />
            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
          </svg>
        </div>
        <h1 className="text-lg font-bold text-[var(--text-primary)]">Access denied</h1>
        <p className="mt-2 text-sm text-[var(--text-muted)]">
          Your role does not allow access to {page ? <code className="break-all text-[var(--text-primary)]">{page}</code> : 'this page'}.
          If you need it, ask your administrator to update your role in Admin › Roles.
        </p>
        <Link
          href="/"
          className="mt-6 inline-flex h-10 items-center justify-center rounded-xl bg-[var(--primary)] px-5 text-sm font-semibold text-white transition hover:bg-[var(--primary-hover)]"
        >
          Back to my dashboard
        </Link>
      </section>
    </main>
  );
}
