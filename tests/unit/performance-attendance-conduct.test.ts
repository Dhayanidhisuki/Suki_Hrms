import { describe, expect, it } from 'vitest';
import {
  attendanceConductScore, parseAttendanceRule, periodMonths, DEFAULT_ATTENDANCE_RULE, type AttendanceFacts,
} from '@/lib/performance/attendanceConduct';
import { feedbackScore, parseFeedbackQuestions, DEFAULT_FEEDBACK_QUESTIONS } from '@/lib/performance/feedback360';
import { blendParts, blendScore } from '@/lib/performance/finalize';

const base: AttendanceFacts = {
  from: '2026-01-01', to: '2026-03-31', months: 3, daysRecorded: 90,
  lateDays: 0, lateMinutes: 0, earlyDays: 0, earlyMinutes: 0, absentDays: 0, lopDays: 0,
  workedMinutes: 0, expectedMinutes: 0, hoursPct: 100, flaggedDays: [], incidents: [],
};
const rule = DEFAULT_ATTENDANCE_RULE;
const inc = (severity: 'MINOR' | 'MAJOR' | 'SEVERE', status = 'OPEN') =>
  ({ id: 1, date: '2026-02-01', type: 'MISCONDUCT', severity, description: 'x', actionTaken: 'NONE', status });

describe('attendance & conduct score', () => {
  it('clean record scores 100', () => {
    expect(attendanceConductScore(base, rule).score).toBe(100);
  });

  it('free late / early days per month are not charged', () => {
    expect(attendanceConductScore({ ...base, lateDays: 3, earlyDays: 3 }, rule).score).toBe(100);
    // 5 late in a quarter: 2 charged × 2 points; 4 early: 1 × 2
    expect(attendanceConductScore({ ...base, lateDays: 5, earlyDays: 4 }, rule).score).toBe(94);
  });

  it('absent and LOP days cost 5 each, half days 2.5', () => {
    expect(attendanceConductScore({ ...base, absentDays: 1.5, lopDays: 1 }, rule).score).toBe(87.5);
  });

  it('hours below target lose a point per %', () => {
    expect(attendanceConductScore({ ...base, hoursPct: 90 }, rule).score).toBe(95);
    expect(attendanceConductScore({ ...base, hoursPct: null }, rule).score).toBe(100);
  });

  it('discipline by severity; withdrawn never counts', () => {
    const f = { ...base, incidents: [inc('MINOR'), inc('MAJOR'), inc('SEVERE', 'WITHDRAWN')] };
    expect(attendanceConductScore(f, rule).score).toBe(80);
  });

  it('floors at 0', () => {
    expect(attendanceConductScore({ ...base, absentDays: 40 }, rule).score).toBe(0);
  });

  it('nothing recorded → no score', () => {
    expect(attendanceConductScore({ ...base, daysRecorded: 0 }, rule).score).toBeNull();
    expect(attendanceConductScore({ ...base, daysRecorded: 0, incidents: [inc('MINOR')] }, rule).score).toBe(95);
  });

  it('rule parsing falls back to defaults for bad values', () => {
    const r = parseAttendanceRule('{"latePoints":4,"absentPoints":-1,"discipline":{"MAJOR":20}}');
    expect(r.latePoints).toBe(4);
    expect(r.absentPoints).toBe(5);
    expect(r.discipline).toEqual({ MINOR: 5, MAJOR: 20, SEVERE: 30 });
    expect(parseAttendanceRule('not json')).toEqual(DEFAULT_ATTENDANCE_RULE);
  });

  it('period months', () => {
    expect(periodMonths(new Date('2026-01-01'), new Date('2026-12-31'))).toBe(12);
    expect(periodMonths(new Date('2026-01-01'), new Date('2026-01-05'))).toBe(1);
  });
});

describe('360 feedback score', () => {
  it('needs the minimum responses', () => {
    expect(feedbackScore([{ ratings: [4, 4] }], 2)).toBeNull();
    expect(feedbackScore([{ ratings: [4, 4] }, { ratings: [5, 3] }], 2)).toBe(80);
  });
  it('questions fall back to the default five', () => {
    expect(parseFeedbackQuestions(null)).toBe(DEFAULT_FEEDBACK_QUESTIONS);
    expect(parseFeedbackQuestions('[{"code":"x y","text":"Hi"}]')).toEqual([{ code: 'X_Y', text: 'Hi' }]);
  });
});

describe('four-part blend', () => {
  it('weights the parts that have a score', () => {
    expect(blendParts([{ score: 80, weightPct: 60 }, { score: 60, weightPct: 15 }, { score: 100, weightPct: 15 }, { score: 70, weightPct: 10 }])).toBe(79);
  });
  it('a missing part drops out and the rest re-normalise', () => {
    expect(blendParts([{ score: 80, weightPct: 60 }, { score: null, weightPct: 15 }, { score: 100, weightPct: 15 }, { score: null, weightPct: 10 }])).toBe(84);
  });
  it('no KPI score → no overall', () => {
    expect(blendParts([{ score: null, weightPct: 60 }, { score: 90, weightPct: 40 }])).toBeNull();
  });
  it('old two-part blend unchanged', () => {
    expect(blendScore(100, 60, 80, 20)).toBe(92);
    expect(blendScore(100, null, 80, 20)).toBe(100);
    expect(blendScore(100, 60, 100, 0)).toBe(100);
  });
});
