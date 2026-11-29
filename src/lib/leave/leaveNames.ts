/**
 * What a leave type is called on screen: its short name (CL, SL, LOP) and full
 * name — never a Leave Master code like "LT01" (2026-11-29). Pure, so pages and
 * the server use the same words.
 *
 * The short name is the code when the code is already a word of letters (CL,
 * LOP, EL), else the initials of the name ("Casual Leave" → CL, "Loss of Pay"
 * → LOP). Comp-off is "CO".
 */

const LETTERS_ONLY = /^[A-Za-z]{1,6}$/;

export function leaveShortName(lm: { code?: string | null; name?: string | null }): string {
  const code = (lm.code ?? '').trim();
  if (code.toUpperCase() === 'COMPOFF') return 'CO';
  if (LETTERS_ONLY.test(code)) return code.toUpperCase();
  const words = (lm.name ?? '').split(/[\s\-_/().]+/).filter(Boolean);
  if (words.length >= 2) return words.map((w) => w[0]).join('').toUpperCase().slice(0, 5);
  if (words.length === 1) return words[0].length <= 5 ? words[0].toUpperCase() : words[0].slice(0, 3).toUpperCase();
  return code || 'Leave';
}

/** "CL — Casual Leave"; just the name when the short form adds nothing. */
export function leaveLabel(lm: { code?: string | null; name?: string | null }): string {
  const short = leaveShortName(lm);
  const name = (lm.name ?? '').trim();
  if (!name) return short;
  return short.toLowerCase() === name.toLowerCase() ? name : `${short} — ${name}`;
}
