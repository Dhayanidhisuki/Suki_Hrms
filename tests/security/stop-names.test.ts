import { describe, expect, it } from 'vitest';
import { areaLabel, nameStops, NEAR_SITE_MIN_M, roundCoord } from '@/lib/stopNames';

// Guindy, Chennai and a point ~100 m / ~2 km away.
const GUINDY = { lat: 13.0067, lon: 80.2206 };
const stop = (lat: number, lon: number, from = '2026-11-09T04:30:00.000Z', to = '2026-11-09T05:18:00.000Z') =>
  ({ lat, lon, from, to, minutes: 48 });

describe('nameStops', () => {
  it('a site visit during the stop names it first', () => {
    const [s] = nameStops([stop(GUINDY.lat, GUINDY.lon)],
      [{ name: 'Guindy Plant', lat: GUINDY.lat, lon: GUINDY.lon, radiusM: 300 }],
      [{ site: 'Apex Motors', checkIn: '2026-11-09T04:40:00.000Z', checkOut: '2026-11-09T05:10:00.000Z', lat: GUINDY.lat, lon: GUINDY.lon }]);
    expect(s).toMatchObject({ placeName: 'Site visit: Apex Motors', placeKind: 'visit' });
  });
  it('a visit at another time does not name it', () => {
    const [s] = nameStops([stop(GUINDY.lat, GUINDY.lon)], [],
      [{ site: 'Apex Motors', checkIn: '2026-11-09T09:00:00.000Z', checkOut: '2026-11-09T09:30:00.000Z', lat: GUINDY.lat, lon: GUINDY.lon }]);
    expect(s.placeName).toBeNull();
  });
  it('inside a site geofence (or within the minimum) is "Near <site>", nearest wins', () => {
    const near = stop(GUINDY.lat + 0.0009, GUINDY.lon); // ~100 m north
    const [s] = nameStops([near], [
      { name: 'Far Depot', lat: GUINDY.lat + 0.018, lon: GUINDY.lon, radiusM: 3000 }, // ~2 km, big geofence
      { name: 'Guindy Plant', lat: GUINDY.lat, lon: GUINDY.lon, radiusM: null },     // ~100 m, default minimum
    ], []);
    expect(s).toMatchObject({ placeName: 'Near Guindy Plant', placeKind: 'site' });
  });
  it('outside every geofence stays unnamed (area looked up later)', () => {
    const [s] = nameStops([stop(GUINDY.lat + 0.01, GUINDY.lon)], [{ name: 'Guindy Plant', lat: GUINDY.lat, lon: GUINDY.lon, radiusM: 100 }], []);
    expect(s).toMatchObject({ placeName: null, placeKind: null });
    expect(NEAR_SITE_MIN_M).toBe(200);
  });
});

describe('area lookup helpers', () => {
  it('rounds positions to ~110 m before they leave the server', () => {
    expect(roundCoord(13.006712345)).toBe(13.007);
    expect(roundCoord(80.22064)).toBe(80.221);
  });
  it('builds "road, locality, city" from a Nominatim address', () => {
    // Real response for 13.007, 80.221 (Guindy, Chennai), 2026-11-10.
    expect(areaLabel({ address: { road: 'Velachery Main Road', neighbourhood: 'Ward 174', suburb: 'Zone 13 Adyar', city: 'Chennai', county: 'Guindy', state_district: 'Chennai District' } }))
      .toBe('Velachery Main Road, Guindy, Chennai');
    expect(areaLabel({ address: { suburb: 'T. Nagar', city: 'Chennai' } })).toBe('T. Nagar, Chennai');
    expect(areaLabel({ address: { village: 'Sriperumbudur', county: 'Kancheepuram' } })).toBe('Sriperumbudur, Kancheepuram');
    expect(areaLabel({ address: { city: 'Chennai' } })).toBe('Chennai');
    expect(areaLabel({ error: 'Unable to geocode' })).toBeNull();
  });
});
