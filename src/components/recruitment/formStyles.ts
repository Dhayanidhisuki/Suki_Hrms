/** The one input look used across the Recruitment forms. */

export const inputClass = 'w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)]';
export const inputStyle = { backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' } as const;
export const labelClass = 'block text-sm font-medium mb-1';
export const labelStyle = { color: 'var(--text-primary)' } as const;
export const hintStyle = { color: 'var(--text-muted)' } as const;
export const errorStyle = { color: 'var(--color-danger)' } as const;

/** Today's calendar date on this computer as yyyy-mm-dd (not the UTC date, which lags in the early morning in India). */
export function localDate(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Digits only, cut to 12, grouped 4 4 4 as they are typed. */
export function formatAadhaar(value: string): string {
  return value.replace(/\D/g, '').slice(0, 12).replace(/(\d{4})(?=\d)/g, '$1 ');
}
