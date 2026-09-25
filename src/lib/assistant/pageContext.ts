/**
 * Answers "what can I do here?" / "explain this page" by finding the
 * registry entry whose route is the longest prefix match of the current
 * pathname — e.g. /ess/leave/history still resolves to the /ess/leave entry.
 */

import type { RegistryEntry } from './routeRegistry';

export function findPageContext(pathname: string, registry: RegistryEntry[]): RegistryEntry | null {
  let best: RegistryEntry | null = null;
  for (const entry of registry) {
    if (pathname === entry.route || pathname.startsWith(`${entry.route}/`)) {
      if (!best || entry.route.length > best.route.length) best = entry;
    }
  }
  return best;
}
