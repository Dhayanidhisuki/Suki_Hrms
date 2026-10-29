import { describe, it, expect } from 'vitest';
import { mergeEventDays, parseDeviceDateTime, type ParsedDeviceDay } from '@/lib/biometricApi';

const day = (userid: string, date: string, inAt: string, outAt?: string): ParsedDeviceDay => ({
  userid,
  username: userid,
  date: parseDeviceDateTime(date)!.date,
  firstIn: parseDeviceDateTime(`${date} ${inAt}`),
  lastOut: outAt ? parseDeviceDateTime(`${date} ${outAt}`) : null,
  eventCount: outAt ? 2 : 1,
});
const ev = (userid: string, at: string) => ({ userid, username: userid, eventdatetime: at });
const hhmm = (p: { at: Date } | null) => (p ? p.at.toISOString().slice(11, 16) : null);

describe('mergeEventDays', () => {
  it('rebuilds a day missing from the rollup from its first and last scan', () => {
    const out = mergeEventDays([], [ev('E022', '29/10/2026 18:40:10'), ev('E022', '29/10/2026 09:35:02'), ev('E022', '29/10/2026 13:01:00')]);
    expect(out).toHaveLength(1);
    expect(out[0].userid).toBe('E022');
    expect(out[0].date.toISOString().slice(0, 10)).toBe('2026-10-29');
    expect(hhmm(out[0].firstIn)).toBe('09:35');
    expect(hhmm(out[0].lastOut)).toBe('18:40');
    expect(out[0].eventCount).toBe(3);
  });

  it('leaves a single scan without an out-punch', () => {
    const [d] = mergeEventDays([], [ev('E029', '29/10/2026 09:34:00')]);
    expect(hhmm(d.firstIn)).toBe('09:34');
    expect(d.lastOut).toBeNull();
  });

  it('does not treat re-scans within 5 minutes of arriving as an out-punch', () => {
    const [d] = mergeEventDays([], [ev('E115', '29/10/2026 09:36:05'), ev('E115', '29/10/2026 09:37:40'), ev('E115', '29/10/2026 09:41:00')]);
    expect(hhmm(d.firstIn)).toBe('09:36');
    expect(d.lastOut).toBeNull();
    expect(d.eventCount).toBe(3);
  });

  it('keeps rollup days as-is and adds nothing for them, matching E-prefixed and zero-padded IDs', () => {
    const daily = [day('075', '29/10/2026', '09:45:00', '19:00:00')];
    const out = mergeEventDays(daily, [ev('E075', '29/10/2026 08:00:00'), ev('75', '29/10/2026 20:00:00')]);
    expect(out).toEqual(daily);
  });

  it('splits scans by calendar day and skips unparseable rows', () => {
    const out = mergeEventDays([], [
      ev('E022', '28/10/2026 09:35:00'),
      ev('E022', '29/10/2026 09:40:00'),
      ev('E022', 'not a date'),
      ev('', '29/10/2026 09:41:00'),
    ]);
    expect(out.map((d) => d.date.toISOString().slice(0, 10)).sort()).toEqual(['2026-10-28', '2026-10-29']);
  });
});
