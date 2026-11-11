/**
 * Field Tracking › Day 360 — names for the places an employee stopped.
 *
 * A stop is found from GPS alone (src/lib/locationTracking.ts findStops), so
 * on its own it is only "Stopped 48 min". This names it, best source first:
 *   1. visit — the employee checked in to a site visit during the stop
 *              (ESS › Site Visits): "Site visit: <site>".
 *   2. site  — the stop is within a Masters › Sites geofence (its radius, at
 *              least NEAR_SITE_MIN_M): "Near <site>".
 *   3. area  — otherwise the locality from OpenStreetMap's Nominatim, looked
 *              up afterwards by the page (src/lib/reverseGeocode.ts):
 *              "Guindy, Chennai". Never a reason or purpose — the app cannot
 *              know why someone stopped.
 * Pure — no database or network — so it is unit-tested directly.
 */

import { distanceMeters } from './haversine';

/** A site counts as "near" within its own geofence radius, but never less than this. */
export const NEAR_SITE_MIN_M = 200;

export type StopPlaceKind = 'visit' | 'site' | 'area';

export interface NamedStop {
  lat: number;
  lon: number;
  from: string;
  to: string;
  minutes: number;
  placeName: string | null;
  placeKind: StopPlaceKind | null;
}

export interface SiteRef { name: string; lat: number; lon: number; radiusM: number | null }
export interface VisitRef { site: string; checkIn: string; checkOut: string | null; lat: number; lon: number }

/** Name each stop from site visits and Masters › Sites; stops matching neither keep a null name (area lookup comes later). */
export function nameStops(
  stops: { lat: number; lon: number; from: string; to: string; minutes: number }[],
  sites: SiteRef[],
  visits: VisitRef[],
): NamedStop[] {
  return stops.map((s) => {
    const from = new Date(s.from).getTime();
    const to = new Date(s.to).getTime();
    // 1. A site visit checked in during the stop (or the visit spans it).
    const visit = visits.find((v) => {
      const vin = new Date(v.checkIn).getTime();
      const vout = v.checkOut ? new Date(v.checkOut).getTime() : vin;
      return vin <= to && vout >= from;
    });
    if (visit) return { ...s, placeName: `Site visit: ${visit.site}`, placeKind: 'visit' as const };
    // 2. The nearest Masters › Sites location whose geofence the stop sits in.
    let best: { name: string; d: number } | null = null;
    for (const site of sites) {
      const d = distanceMeters(s.lat, s.lon, site.lat, site.lon);
      if (d <= Math.max(site.radiusM ?? 0, NEAR_SITE_MIN_M) && (!best || d < best.d)) best = { name: site.name, d };
    }
    if (best) return { ...s, placeName: `Near ${best.name}`, placeKind: 'site' as const };
    return { ...s, placeName: null, placeKind: null };
  });
}

/** Coordinates rounded to ~110 m: what is sent to the place lookup and used as its cache key. */
export function roundCoord(v: number): number {
  return Math.round(v * 1000) / 1000;
}

/** Administrative units OpenStreetMap stores as neighbourhood / suburb in Indian cities ("Ward 174", "Zone 13 Adyar") — not place names people use. */
const ADMIN_UNIT = /^(ward|zone|division|circle)\b/i;

/**
 * A short label from a Nominatim reverse-geocode response:
 * "<road>, <locality>, <city>" — e.g. "Velachery Main Road, Guindy, Chennai".
 * Ward / zone numbers are skipped; in Indian cities the locality people use
 * is often OpenStreetMap's `county` (taluk), used when nothing better exists.
 */
export function areaLabel(json: unknown): string | null {
  const a = (json as { address?: Record<string, string> } | null)?.address;
  if (!a) return null;
  const usable = (v: string | undefined) => (v && !ADMIN_UNIT.test(v.trim()) ? v.trim() : null);
  const town = usable(a.city) ?? usable(a.town) ?? usable(a.municipality) ?? null;
  const local = usable(a.neighbourhood) ?? usable(a.quarter) ?? usable(a.suburb) ?? usable(a.village) ?? usable(a.hamlet)
    ?? (a.county && a.county !== town ? usable(a.county) : null) ?? null;
  const road = usable(a.road);
  const parts = [road, local, town ?? usable(a.county) ?? usable(a.state_district)]
    .filter((p, i, arr): p is string => !!p && arr.indexOf(p) === i);
  return parts.length ? parts.join(', ').slice(0, 80) : null;
}
