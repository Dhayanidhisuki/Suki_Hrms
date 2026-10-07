import type { IconName } from '@/components/layout/NavIcons';

/**
 * Best-effort icon for a DataTable column header, guessed from its label so
 * ~135 existing tables get icon-led headers without editing every page.
 * `Column.icon` always wins when a page sets one explicitly; this is the
 * fallback. Order matters — more specific keywords are checked first so e.g.
 * "Employee Code" matches "code" correctly rather than "employee".
 *
 * Returns undefined (no icon) rather than guessing wrong when nothing in the
 * label matches a keyword — a missing icon is harmless, a misleading one isn't.
 */
const RULES: Array<[RegExp, IconName]> = [
  [/\b(email|e-mail)\b/i, 'mail'],
  [/\b(mobile|phone|contact no|contact number|whatsapp)\b/i, 'phone'],
  [/\b(location|site|city|address|branch)\b/i, 'map-pin'],
  [/\b(code|id no|application no|emp\.? ?id)\b/i, 'hash'],
  [/\b(amount|salary|ctc|pay|wage|bonus|incentive|fee|price|cost|budget)\b/i, 'currency'],
  [/\b(attachment|document|file|proof|upload)\b/i, 'attachment'],
  [/\b(link|url|domain|website)\b/i, 'link'],
  [/\b(date|from|to|period|month|year|duration)\b/i, 'calendar'],
  [/\b(time|duration|hours?)\b/i, 'clock'],
  [/\b(status|stage|state)\b/i, 'check'],
  [/\b(department|dept)\b/i, 'department'],
  [/\b(designation|role|position|title)\b/i, 'recruitment'],
  [/\b(manager|approver|reporting)\b/i, 'profile'],
  [/\b(employee|candidate|person|contact|name)\b/i, 'employee'],
  [/\b(description|reason|remarks?|notes?|comments?)\b/i, 'document'],
  [/\b(company|organization|org)\b/i, 'masters'],
];

export function guessColumnIcon(label: string): IconName | undefined {
  for (const [pattern, icon] of RULES) {
    if (pattern.test(label)) return icon;
  }
  return undefined;
}
