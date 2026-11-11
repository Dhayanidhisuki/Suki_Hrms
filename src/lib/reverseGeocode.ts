/**
 * Locality name for a map position, from OpenStreetMap's Nominatim — used to
 * name Day 360 stops that match no site (src/lib/stopNames.ts).
 *
 * Nominatim's usage policy (operations.osmfoundation.org/policies/nominatim):
 * at most one request per second, an identifying User-Agent and Referer, and
 * cache results. So: requests are queued one per 1.1 s, results (and misses)
 * are cached in memory by position rounded to ~110 m, and only that rounded
 * position is sent — no name, id or time. Off with STOP_AREA_LOOKUP=off.
 * Any failure (no network from the server, timeout, rate limit) returns null
 * and the stop simply stays unnamed.
 */

import { areaLabel, roundCoord } from './stopNames';
import { appBaseUrl } from './appBaseUrl';

const SPACING_MS = 1100;
const TIMEOUT_MS = 5000;
const MAX_CACHE = 5000;

type Store = { cache: Map<string, string | null>; chain: Promise<unknown>; last: number };
const g = globalThis as unknown as { __hrmsReverseGeocode?: Store };
const store: Store = g.__hrmsReverseGeocode ?? (g.__hrmsReverseGeocode = { cache: new Map(), chain: Promise.resolve(), last: 0 });

export function areaLookupEnabled(): boolean {
  return (process.env.STOP_AREA_LOOKUP ?? '').trim().toLowerCase() !== 'off';
}

async function lookup(lat: number, lon: number): Promise<string | null> {
  const wait = store.last + SPACING_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  store.last = Date.now();
  const base = (() => { try { return appBaseUrl() ?? ''; } catch { return ''; } })();
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=16&addressdetails=1&lat=${lat}&lon=${lon}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        'User-Agent': `SukiHRMS/1.0 (field tracking stop names${base ? `; ${base}` : ''})`,
        ...(base ? { Referer: base } : {}),
        'Accept-Language': 'en',
      },
    });
    if (!res.ok) return null;
    return areaLabel(await res.json());
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** The locality for a position, or null. Cached; queued to one request per ~second. */
export async function areaName(lat: number, lon: number): Promise<string | null> {
  if (!areaLookupEnabled() || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const rlat = roundCoord(lat);
  const rlon = roundCoord(lon);
  const key = `${rlat},${rlon}`;
  if (store.cache.has(key)) return store.cache.get(key) ?? null;
  const job = store.chain.then(() => (store.cache.has(key) ? store.cache.get(key) ?? null : lookup(rlat, rlon)));
  store.chain = job.catch(() => null);
  const name = await job;
  if (store.cache.size >= MAX_CACHE) {
    const oldest = store.cache.keys().next().value;
    if (oldest !== undefined) store.cache.delete(oldest);
  }
  store.cache.set(key, name);
  return name;
}
