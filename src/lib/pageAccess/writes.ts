/** Which writes a role's page list allows. Server only: the generated map is not sent to the browser. */

import { API_WRITES } from './apiWrites.generated';
import { cleanPath, levelFor, type PageAccess } from './catalog';

const WRITE_PATTERNS = Object.entries(API_WRITES).map(([pattern, pages]) => ({ segs: pattern.split('/').slice(1), pages }));

/** Pages whose code makes a write to this API path; [] when no page is known for it. */
export function pagesWriting(apiPath: string): string[] {
  const segs = cleanPath(apiPath).split('/').slice(1);
  let best: { len: number; literals: number; pages: string[] } | null = null;
  for (const w of WRITE_PATTERNS) {
    if (w.segs.length > segs.length || !w.segs.every((s, i) => s === ':' || s === segs[i])) continue;
    const literals = w.segs.filter((s) => s !== ':').length;
    if (!best || w.segs.length > best.len || (w.segs.length === best.len && literals > best.literals)) {
      best = { len: w.segs.length, literals, pages: w.pages };
    }
  }
  return best?.pages ?? [];
}

/**
 * May a role with this list make the write? Refused only when every page
 * that makes it is below Edit. A write that also belongs to a person's own
 * screens, or to no page, is left to the permission checks.
 */
export function mayWrite(apiPath: string, access: PageAccess): boolean {
  const pages = pagesWriting(apiPath);
  if (pages.length === 0) return true;
  return pages.some((p) => {
    const l = levelFor(p, access);
    return l === null || l === 'EDIT';
  });
}
