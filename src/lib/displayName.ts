/**
 * One place that turns a person's name parts into something displayable.
 *
 * Before this, roughly a dozen screens each built a name inline with
 * `${firstName} ${lastName}`. Employee.lastName is a required column, so users
 * who have no surname to enter type a placeholder — "-" was the convention in
 * this database — and every one of those screens rendered "Suresh -".
 *
 * scripts/clear-placeholder-last-names.mjs cleaned the existing rows; this
 * strips them at render time so a newly typed one never reaches the UI.
 *
 * Deliberately tolerant about its input: callers select name fields with
 * varying nullability, and some carry an optional middle name.
 */

/** Values people type to mean "there isn't one". Compared trimmed, lower-cased. */
const PLACEHOLDERS = new Set(['-', '--', '.', 'na', 'n/a', 'nil', 'null']);

function meaningful(part: string | null | undefined): string {
  const v = (part ?? '').trim();
  return PLACEHOLDERS.has(v.toLowerCase()) ? '' : v;
}

export interface NameParts {
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
}

/**
 * "Suresh", "Lingu Prasath", "" — never "Suresh -" and never a stray double
 * space from an empty middle name.
 */
export function displayName(parts: NameParts | null | undefined): string {
  if (!parts) return '';
  return [parts.firstName, parts.middleName, parts.lastName]
    .map(meaningful)
    .filter(Boolean)
    .join(' ');
}

/** "Suresh (EMP027)" — the form the pickers use. Falls back to the code alone. */
export function displayNameWithCode(
  parts: (NameParts & { employeeCode?: string | null }) | null | undefined
): string {
  const name = displayName(parts);
  const code = (parts?.employeeCode ?? '').trim();
  if (name && code) return `${name} (${code})`;
  return name || code;
}
