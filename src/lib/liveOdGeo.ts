/**
 * Location proof for a live On-Duty (Masters > Attendance Rules > On-Duty).
 *
 * At OD out and OD in the phone's position is compared with the Masters > Sites
 * site the employee picked. Pure, so the rule is testable without a database.
 *
 *   ok              within the site's radius (+ the policy's tolerance)
 *   outside         farther than that
 *   no_location     no position was sent (location off / denied)
 *   no_site_coords  the site has no latitude/longitude, so it cannot be judged
 *   others          "Others" (no site): a position was sent, nothing to compare
 *   poor_accuracy   would be ok, but the phone's own error is above the policy limit
 */
import { distanceMeters } from './haversine';

export type GeoMode = 'OFF' | 'FLAG' | 'BLOCK';
export type GeoVerdict = 'ok' | 'outside' | 'no_location' | 'no_site_coords' | 'others' | 'poor_accuracy';

/** Site radius when a Masters > Sites row has none (same default as the web punch geofence). */
export const DEFAULT_SITE_RADIUS_M = 200;

export type GeoPoint = { latitude: number; longitude: number; accuracy?: number | null } | null | undefined;
export type GeoSite = { latitude: unknown; longitude: unknown; radiusMeters: number | null } | null | undefined;

export type GeoResult = { verdict: GeoVerdict; distanceM: number | null; allowedM: number | null };

export function judgeLiveOdPoint(args: { site: GeoSite; point: GeoPoint; toleranceM: number; maxAccuracyM: number }): GeoResult {
  const { site, point, toleranceM, maxAccuracyM } = args;
  if (!point || !Number.isFinite(point.latitude) || !Number.isFinite(point.longitude)) {
    return { verdict: 'no_location', distanceM: null, allowedM: null };
  }
  if (!site) return { verdict: 'others', distanceM: null, allowedM: null };
  const lat = site.latitude == null ? NaN : Number(site.latitude);
  const lon = site.longitude == null ? NaN : Number(site.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return { verdict: 'no_site_coords', distanceM: null, allowedM: null };
  const distanceM = Math.round(distanceMeters(point.latitude, point.longitude, lat, lon));
  const allowedM = (site.radiusMeters ?? DEFAULT_SITE_RADIUS_M) + Math.max(0, toleranceM);
  if (distanceM > allowedM) return { verdict: 'outside', distanceM, allowedM };
  if (point.accuracy != null && point.accuracy > maxAccuracyM) return { verdict: 'poor_accuracy', distanceM, allowedM };
  return { verdict: 'ok', distanceM, allowedM };
}

/** Start OD needs the phone's location: the company asks for it, or it refuses an OD outside the site (which a missing location would get around). */
export function startNeedsLocation(policy: { geoMode: GeoMode; requireLocation: boolean }): boolean {
  return policy.requireLocation || policy.geoMode === 'BLOCK';
}

/** Short words for approvers and employees. `siteName` is the site picked, if any. */
export function geoLabel(verdict: string | null | undefined, distanceM: number | null | undefined, siteName?: string | null): string {
  const away = distanceM != null ? (distanceM >= 1000 ? `${(distanceM / 1000).toFixed(1)} km` : `${distanceM} m`) : '';
  switch (verdict) {
    case 'ok': return `At ${siteName ?? 'the site'}${away ? ` (${away} from it)` : ''}`;
    case 'outside': return `Outside ${siteName ?? 'the site'} — ${away} away`;
    case 'poor_accuracy': return `Weak GPS${away ? ` — ${away} from ${siteName ?? 'the site'}` : ''}`;
    case 'no_location': return 'Location not captured';
    case 'no_site_coords': return `${siteName ?? 'The site'} has no coordinates — not checked`;
    case 'others': return 'Location captured (no site to compare)';
    default: return '';
  }
}

/** A verdict an approver should look twice at. */
export function geoNeedsAttention(verdict: string | null | undefined): boolean {
  return verdict === 'outside' || verdict === 'no_location' || verdict === 'poor_accuracy';
}
