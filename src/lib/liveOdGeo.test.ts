import { describe, expect, it } from 'vitest';
import { geoLabel, geoNeedsAttention, judgeLiveOdPoint, startNeedsLocation } from './liveOdGeo';

// Suki Software Solutions - Hosur, as in Masters > Sites.
const site = { latitude: '12.749727', longitude: '77.793618', radiusMeters: 200 };
const at = (dLat: number) => ({ latitude: 12.749727 + dLat, longitude: 77.793618, accuracy: 20 });
const rules = { toleranceM: 100, maxAccuracyM: 200 };

describe('judgeLiveOdPoint', () => {
  it('ok on the site', () => {
    expect(judgeLiveOdPoint({ site, point: at(0), ...rules })).toMatchObject({ verdict: 'ok', distanceM: 0, allowedM: 300 });
  });
  it('ok inside radius + tolerance, outside beyond it', () => {
    // 0.002 deg of latitude is about 222 m
    expect(judgeLiveOdPoint({ site, point: at(0.002), ...rules }).verdict).toBe('ok');
    const far = judgeLiveOdPoint({ site, point: at(0.004), ...rules }); // about 445 m
    expect(far.verdict).toBe('outside');
    expect(far.distanceM).toBeGreaterThan(400);
  });
  it('no tolerance means the radius only', () => {
    expect(judgeLiveOdPoint({ site, point: at(0.002), toleranceM: 0, maxAccuracyM: 200 }).verdict).toBe('outside');
  });
  it('a site without a radius uses 200 m', () => {
    expect(judgeLiveOdPoint({ site: { ...site, radiusMeters: null }, point: at(0.003), toleranceM: 0, maxAccuracyM: 200 }).verdict).toBe('outside'); // about 333 m
    expect(judgeLiveOdPoint({ site: { ...site, radiusMeters: null }, point: at(0.001), toleranceM: 0, maxAccuracyM: 200 }).verdict).toBe('ok');
  });
  it('no_location when nothing was sent', () => {
    expect(judgeLiveOdPoint({ site, point: null, ...rules }).verdict).toBe('no_location');
    expect(judgeLiveOdPoint({ site: null, point: undefined, ...rules }).verdict).toBe('no_location');
  });
  it('no_site_coords when the site has none', () => {
    expect(judgeLiveOdPoint({ site: { latitude: null, longitude: null, radiusMeters: 200 }, point: at(0), ...rules })).toMatchObject({ verdict: 'no_site_coords', distanceM: null });
  });
  it('others when there is no site', () => {
    expect(judgeLiveOdPoint({ site: null, point: at(0), ...rules }).verdict).toBe('others');
  });
  it('poor_accuracy only when it would otherwise be ok', () => {
    expect(judgeLiveOdPoint({ site, point: { ...at(0), accuracy: 800 }, ...rules }).verdict).toBe('poor_accuracy');
    expect(judgeLiveOdPoint({ site, point: { ...at(0.004), accuracy: 800 }, ...rules }).verdict).toBe('outside');
  });
});

describe('labels', () => {
  it('reads in words', () => {
    expect(geoLabel('ok', 40, 'Hosur')).toBe('At Hosur (40 m from it)');
    expect(geoLabel('outside', 1500, 'Hosur')).toBe('Outside Hosur — 1.5 km away');
    expect(geoLabel('no_location', null)).toBe('Location not captured');
    expect(geoLabel(null, null)).toBe('');
  });
  it('flags what an approver should look at', () => {
    expect(['outside', 'no_location', 'poor_accuracy'].every(geoNeedsAttention)).toBe(true);
    expect(['ok', 'others', 'no_site_coords', null].some(geoNeedsAttention)).toBe(false);
  });
});

describe('startNeedsLocation', () => {
  it('needed when the company asks for it, and always in BLOCK', () => {
    expect(startNeedsLocation({ geoMode: 'BLOCK', requireLocation: false })).toBe(true);
    expect(startNeedsLocation({ geoMode: 'OFF', requireLocation: true })).toBe(true);
  });
  it('optional otherwise', () => {
    expect(startNeedsLocation({ geoMode: 'OFF', requireLocation: false })).toBe(false);
    expect(startNeedsLocation({ geoMode: 'FLAG', requireLocation: false })).toBe(false);
  });
});
