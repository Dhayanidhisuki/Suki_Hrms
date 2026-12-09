/**
 * The location proof of a live On-Duty for approvers (src/lib/liveOdGeo.ts):
 * where the phone was at OD out and OD in, how far from the site picked, and a map
 * link. Shown in On-Duty Approvals and on Today's OD. An OD filed the ordinary way
 * shows just the place the form was filed from.
 */
import { MapPin } from 'lucide-react';
import { geoLabel, geoNeedsAttention } from '@/lib/liveOdGeo';

export type OdProofFields = {
  /** Site picked, or the typed place for "Others". */
  place?: string | null;
  startGeo?: string | null;
  startDistanceM?: number | null;
  startLat?: number | null;
  startLng?: number | null;
  endGeo?: string | null;
  endDistanceM?: number | null;
  endLat?: number | null;
  endLng?: number | null;
  /** Live OD that has ended (so a missing OD-in position is meaningful). */
  ended?: boolean;
};

const mapHref = (lat: number, lng: number) => `https://www.google.com/maps?q=${lat},${lng}`;

function Line({ when, geo, distanceM, lat, lng, place }: { when: string; geo?: string | null; distanceM?: number | null; lat?: number | null; lng?: number | null; place?: string | null }) {
  const hasPoint = lat != null && lng != null;
  const text = geo ? geoLabel(geo, distanceM, place) : hasPoint ? 'Location captured' : 'Location not captured';
  const bad = geo ? geoNeedsAttention(geo) : !hasPoint;
  return (
    <div className="flex items-start gap-1 text-xs" style={{ color: bad ? 'var(--color-danger)' : 'var(--text-secondary)' }}>
      <span className="font-medium" style={{ color: 'var(--text-muted)' }}>{when}</span>
      <span>{text}</span>
      {hasPoint && (
        <a href={mapHref(lat!, lng!)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 underline" style={{ color: 'var(--primary)' }} aria-label={`${when} location on the map`}>
          <MapPin className="h-3 w-3" aria-hidden /> map
        </a>
      )}
    </div>
  );
}

export function LiveOdProof({ p }: { p: OdProofFields }) {
  return (
    <div className="space-y-0.5">
      <Line when="Out" geo={p.startGeo} distanceM={p.startDistanceM} lat={p.startLat} lng={p.startLng} place={p.place} />
      {p.ended && <Line when="In" geo={p.endGeo} distanceM={p.endDistanceM} lat={p.endLat} lng={p.endLng} place={p.place} />}
    </div>
  );
}

/** An ordinary (dated) OD: only the position the form was filed from. */
export function FiledFrom({ lat, lng }: { lat?: number | null; lng?: number | null }) {
  if (lat == null || lng == null) return <span className="text-xs" style={{ color: 'var(--text-muted)' }}>—</span>;
  return (
    <a href={mapHref(lat, lng)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-xs underline" style={{ color: 'var(--primary)' }}>
      <MapPin className="h-3 w-3" aria-hidden /> Filed from here
    </a>
  );
}
