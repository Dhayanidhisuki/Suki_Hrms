import { describe, it, expect } from 'vitest';
import { fromIstWallClock, istWallClock, latestOut, utcMidnight } from '@/lib/attendancePunch';

describe('HRMS punch uses the Indian wall clock', () => {
  it('a punch at 02:11 IST on 30 Oct is dated 30 Oct and reads 02:11 (it used to land on 29 Oct at 20:41)', () => {
    const realInstant = new Date('2026-10-29T20:41:00Z'); // = 02:11 IST on 30 Oct
    const wall = istWallClock(realInstant);
    expect(wall.toISOString()).toBe('2026-10-30T02:11:00.000Z');
    expect(utcMidnight(wall).toISOString()).toBe('2026-10-30T00:00:00.000Z');
  });

  it('a punch at 10:00 IST keeps its date and reads 10:00 (it used to read 04:30)', () => {
    const wall = istWallClock(new Date('2026-10-30T04:30:00Z'));
    expect(wall.toISOString()).toBe('2026-10-30T10:00:00.000Z');
    expect(utcMidnight(wall).toISOString()).toBe('2026-10-30T00:00:00.000Z');
  });

  it('converts a stored wall-clock time back to the real instant', () => {
    const real = new Date('2026-10-29T20:41:00Z');
    expect(fromIstWallClock(istWallClock(real)).toISOString()).toBe(real.toISOString());
  });
});

describe('web card shows the day\'s check-out from any source (last out)', () => {
  const t = (hhmm: string) => new Date(`2026-11-02T${hhmm}:00.000Z`);

  it('a biometric check-out shows on the web card', () => {
    expect(latestOut([
      { source: 'biometric', outTime: t('18:40') },
      { source: 'hrms', outTime: null },
    ])).toEqual({ outTime: t('18:40'), source: 'biometric' });
  });

  it('bio 18:40, app 18:45, web 18:40 → app 18:45', () => {
    expect(latestOut([
      { source: 'biometric', outTime: t('18:40') },
      { source: 'app', outTime: t('18:45') },
      { source: 'hrms', outTime: t('18:40') },
    ])).toEqual({ outTime: t('18:45'), source: 'app' });
  });

  it('a later web punch-out replaces it', () => {
    expect(latestOut([
      { source: 'biometric', outTime: t('18:40') },
      { source: 'app', outTime: t('18:45') },
      { source: 'hrms', outTime: t('18:50') },
    ])).toEqual({ outTime: t('18:50'), source: 'hrms' });
  });

  it('no check-out anywhere → null', () => {
    expect(latestOut([{ source: 'app', outTime: null }])).toBeNull();
  });
});
