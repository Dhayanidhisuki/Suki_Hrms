'use client';

/** Small pieces shared by the Document Templates page (Masters → Communication). */

export const inputCls = 'w-full rounded-lg border px-3 py-2 text-sm outline-none transition focus:ring-2';
export const inputStyle = { borderColor: 'var(--border-main)', background: 'var(--bg-card)', color: 'var(--text-primary)' } as const;
export const labelCls = 'mb-1 block text-xs font-medium';
export const labelStyle = { color: 'var(--text-secondary, var(--text-primary))' } as const;

export function Kpi({ label, value, sub, tone }: { label: string; value: number | string; sub: string; tone?: string }) {
  return (
    <div className="rounded-xl border px-4 py-3" style={{ borderColor: 'var(--border-main)', background: 'var(--bg-card)' }}>
      <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{label}</div>
      <div className="mt-0.5 text-xl font-semibold" style={{ color: tone ?? 'var(--text-primary)' }}>{value}</div>
      <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{sub}</div>
    </div>
  );
}

export function Toggle({ on, onChange, title, disabled }: { on: boolean; onChange: (v: boolean) => void; title?: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      title={title}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition disabled:cursor-not-allowed disabled:opacity-50"
      style={{ background: on ? 'var(--color-success)' : 'var(--border-strong, #cbd5e1)' }}
    >
      <span className="inline-block h-4 w-4 rounded-full bg-white shadow transition" style={{ transform: `translateX(${on ? 18 : 2}px)` }} />
    </button>
  );
}

export const fmtDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

/** A PDF from a POST endpoint, shown in an iframe — debounced, the old object URL released. */
export async function postForPdf(url: string, body: unknown): Promise<{ url: string; headers: Headers } | { error: string }> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    return { error: (j as { error?: string }).error ?? `Preview failed (${res.status})` };
  }
  const blob = await res.blob();
  return { url: URL.createObjectURL(blob), headers: res.headers };
}

export function decodeHeaderList<T>(h: Headers, name: string): T[] {
  try {
    return JSON.parse(decodeURIComponent(h.get(name) ?? '[]')) as T[];
  } catch {
    return [];
  }
}
