import { describe, expect, it } from 'vitest';
import { parseCosecDaily } from './matrixApi';

const iso = (d: Date | undefined) => d?.toISOString();

describe('parseCosecDaily', () => {
  it('reads the Neo Heights layout (full date-time punches)', () => {
    const body = [
      'UserID|UserName|ProcessDate|Punch1|Punch2|WorkingShift|LateIn|EarlyOut|Overtime|WorkTime',
      '009|TEST ONE|07/11/2026|07/11/2026 09:25:31|07/11/2026 13:24:43|GS|25|0|0|239',
      '<EOT>',
    ].join('\r\n');
    const [d] = parseCosecDaily(body);
    expect(d.userid).toBe('009');
    expect(iso(d.date)).toBe('2026-11-07T00:00:00.000Z');
    expect(iso(d.firstIn?.at)).toBe('2026-11-07T09:25:00.000Z');
    expect(iso(d.lastOut?.at)).toBe('2026-11-07T13:24:00.000Z');
  });

  it('reads the KUN layout (shift column first, time-only punches)', () => {
    const body = [
      'UserID|UserName|ProcessDate|WorkingShift|Punch1_Time|OutPunch_Time|LateIn_HHMM|EarlyOut_HHMM|Overtime_HHMM|WorkTime_HHMM|FirstHalf|SecondHalf|SUMMARY',
      '0017|Test Absent|21/11/2026||||00:00|00:00|00:00|00:00|AB|AB|No Punches Available',
      '0022|Test Two|21/11/2026|GS|10:37:34|20:21:45|00:00|00:00|02:51|09:44|AB|PR|AB:Late-IN',
      '0052|Test Three|21/11/2026|GS|09:15:08||00:00|00:00|00:00|00:00|AB|AB|',
    ].join('\n');
    const days = parseCosecDaily(body);
    expect(days.map((d) => d.userid)).toEqual(['0022', '0052']);
    expect(iso(days[0].firstIn?.at)).toBe('2026-11-21T10:37:00.000Z');
    expect(iso(days[0].lastOut?.at)).toBe('2026-11-21T20:21:00.000Z');
    expect(days[0].eventCount).toBe(2);
    expect(days[1].lastOut).toBeNull();
    expect(days[1].eventCount).toBe(1);
  });

  it('rolls a KUN night-shift out-punch past midnight to the next day', () => {
    const body = [
      'UserID|UserName|ProcessDate|WorkingShift|Punch1_Time|OutPunch_Time|SUMMARY',
      '1441|Test Night|20/11/2026|NS|20:05:10|06:02:44|',
    ].join('\n');
    const [d] = parseCosecDaily(body);
    expect(iso(d.date)).toBe('2026-11-20T00:00:00.000Z');
    expect(iso(d.lastOut?.at)).toBe('2026-11-21T06:02:00.000Z');
    expect(iso(d.lastOut?.date)).toBe('2026-11-21T00:00:00.000Z');
  });
});
