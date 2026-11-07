// Field Tracking maths (pure — no database). Lives in this no-DB suite so CI runs it.
import { describe, expect, it } from 'vitest';
import { findStops, travelledMeters } from '@/lib/locationTracking';

const t0 = new Date('2026-11-08T04:00:00Z');
const at = (min: number) => new Date(t0.getTime() + min * 60_000);
// ~0.009 degrees of latitude ≈ 1 km
const north = (km: number) => 12.9716 + km * 0.008993;

describe('travelledMeters', () => {
  it('adds up real movement', () => {
    const pts = [0, 1, 2, 3].map((k, i) => ({ lat: north(k), lon: 77.5946, at: at(i * 5), accuracyM: 10 }));
    expect(travelledMeters(pts) / 1000).toBeCloseTo(3, 1);
  });
  it('ignores GPS jitter while standing still', () => {
    const pts = Array.from({ length: 12 }, (_, i) => ({ lat: 12.9716 + (i % 2) * 0.0001, lon: 77.5946, at: at(i * 5), accuracyM: 15 }));
    expect(travelledMeters(pts)).toBe(0);
  });
  it('ignores impossible jumps and very inaccurate fixes', () => {
    const pts = [
      { lat: north(0), lon: 77.5946, at: at(0), accuracyM: 10 },
      { lat: north(80), lon: 77.5946, at: at(5), accuracyM: 10 }, // 80 km in 5 min
      { lat: north(1), lon: 77.5946, at: at(10), accuracyM: 900 }, // 900 m accuracy
      { lat: north(1), lon: 77.5946, at: at(15), accuracyM: 10 },
    ];
    expect(travelledMeters(pts) / 1000).toBeCloseTo(1, 1);
  });
});

describe('findStops', () => {
  it('finds a 20-minute stop and ignores a 5-minute pause', () => {
    const pts = [
      { lat: north(0), lon: 77.5946, at: at(0) },
      { lat: north(0) + 0.0002, lon: 77.5946, at: at(10) },
      { lat: north(0), lon: 77.5946, at: at(20) },
      { lat: north(2), lon: 77.5946, at: at(30) },
      { lat: north(2), lon: 77.5946, at: at(35) },
      { lat: north(4), lon: 77.5946, at: at(45) },
    ];
    const stops = findStops(pts);
    expect(stops).toHaveLength(1);
    expect(stops[0]!.minutes).toBe(20);
  });
});
