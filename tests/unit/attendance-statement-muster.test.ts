/**
 * Attendance Statement in muster form (2026-11-29): the letter per day, what
 * each line shows, the day columns and which lines are drawn.
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LINES,
  datesBetween,
  dayNote,
  lineValue,
  shownLines,
  statementCode,
  statementMusterXlsxBlob,
  type StatementDay,
  type StatementRow,
} from '@/lib/attendanceStatementMuster';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';

const day = (over: Partial<StatementDay> = {}): StatementDay => ({
  id: 1,
  date: '2026-11-03',
  dayOfWeek: 'Tue',
  shiftCode: 'GS',
  shiftName: 'General',
  shiftTime: '09:00-18:00',
  status: 'Present',
  inTime: '09:12:40',
  outTime: '18:05:00',
  workingMinutes: 533,
  workingHours: 8.88,
  lateMinutes: 12,
  earlyOutMinutes: 0,
  otMinutesCalculated: 0,
  otMinutesApproved: null,
  otApprovalStatus: '—',
  otSettlementType: '—',
  lomApprovalStatus: '—',
  lomApprovedMinutes: null,
  isHolidayWorked: false,
  isWeeklyOffWorked: false,
  source: 'biometric',
  remarks: null,
  ...over,
});

describe('status letters', () => {
  it('gives each saved status its muster letter', () => {
    expect(['Present', 'Absent', 'HalfDay', 'Leave', 'OnDuty', 'WeeklyOff', 'Holiday', 'LOP', 'MissingPunch', 'Permission'].map(statementCode))
      .toEqual(['P', 'A', '½', 'L', 'OD', 'WO', 'HO', 'LOP', 'MP', 'PR']);
  });
  it('shows an unknown status as it is', () => {
    expect(statementCode('Suspended')).toBe('Suspended');
  });
});

describe('line values', () => {
  it('shows the day in each line', () => {
    const d = day();
    expect(lineValue(d, 'status')).toBe('P');
    expect(lineValue(d, 'shift')).toBe('GS');
    expect(lineValue(d, 'in')).toBe('09:12');
    expect(lineValue(d, 'out')).toBe('18:05');
    expect(lineValue(d, 'hrs')).toBe(8.88);
    expect(lineValue(d, 'late')).toBe(12);
  });
  it('leaves zero and missing values blank', () => {
    const d = day({ status: 'WeeklyOff', shiftCode: '—', inTime: '—', outTime: '—', workingMinutes: 0, workingHours: 0, lateMinutes: 0 });
    expect(lineValue(d, 'status')).toBe('WO');
    for (const key of ['shift', 'in', 'out', 'hrs', 'late', 'early', 'ot'] as const) expect(lineValue(d, key)).toBe('');
  });
  it('is blank on every line for a day with no record', () => {
    for (const l of shownLines(['shift', ...DEFAULT_LINES])) expect(lineValue(undefined, l.key)).toBe('');
  });
});

describe('hover text', () => {
  it('names what has no line of its own', () => {
    const note = dayNote(day({ otMinutesCalculated: 45, otMinutesApproved: 30, otApprovalStatus: 'approved', otSettlementType: 'payment', lomApprovalStatus: 'pending', isWeeklyOffWorked: true }));
    expect(note).toContain('2026-11-03 (Tue): Present');
    expect(note).toContain('Shift GS 09:00-18:00');
    expect(note).toContain('OT 45 min, approved 30 (approved), payment');
    expect(note).toContain('LOM pending');
    expect(note).toContain('Weekly off worked');
  });
});

describe('lines drawn', () => {
  it('always starts with Status and keeps the fixed order', () => {
    expect(shownLines(['ot', 'in']).map((l) => l.key)).toEqual(['status', 'in', 'ot']);
    expect(shownLines([]).map((l) => l.key)).toEqual(['status']);
  });
});

describe('day columns', () => {
  it('lists every day of the range, across a month end', () => {
    expect(datesBetween('2026-10-30', '2026-11-02')).toEqual(['2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02']);
    expect(datesBetween('2026-11-16', '2026-11-16')).toEqual(['2026-11-16']);
    expect(datesBetween('2026-11-01', '2026-11-30')).toHaveLength(30);
  });
});

describe('Excel file', () => {
  const row: StatementRow = {
    id: 7,
    employeeCode: 'EMP007',
    oldEmployeeCode: 'E007',
    employeeName: 'Asha R',
    department: 'Stores',
    designation: 'Clerk',
    summary: {
      totalWorkingDays: 26, payableDays: 25, presentDays: 1, absentDays: 0, leaveDays: 0, lopDays: 0,
      otMinutesTotal: 45, lateMinutesTotal: 12, earlyOutMinutesTotal: 0, holidayWorkedDays: 0,
      permissionHours: 0, permissionExcessHours: 0, elDays: 0, clDays: 0, slDays: 0, mlDays: 0, plDays: 0,
      compOffDays: 0, otherLeaveDays: 0, status: 'OPEN',
    },
    dailyBreakdown: [
      day({ date: '2026-11-02', dayOfWeek: 'Mon', otMinutesCalculated: 45 }),
      day({ date: '2026-11-04', dayOfWeek: 'Wed', status: 'LOP', inTime: '—', outTime: '—', workingMinutes: 0, workingHours: 0, lateMinutes: 0 }),
    ],
    totalDays: 2, presentDays: 1, absentDays: 0, halfDays: 0, weeklyOffDays: 0, holidayDays: 0, leaveDays: 0,
    onDutyDays: 0, lopDays: 1, missingPunchDays: 0, permissionDays: 0,
  };

  it('lays the statement out as a muster: a row per line, a column per day, totals on the Status row', async () => {
    const blob = await statementMusterXlsxBlob({
      title: 'Attendance Statement — November 2026',
      dates: ['2026-11-02', '2026-11-03', '2026-11-04'],
      lines: ['in', 'late', 'ot'],
      rows: [row],
    });
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await blob.arrayBuffer());
    const ws = wb.worksheets[0];
    let head = 0;
    ws.eachRow((r, n) => { if (!head && r.getCell(4).value === 'Line') head = n; });
    expect(head).toBeGreaterThan(0);
    const values = (n: number) => Array.from({ length: 17 }, (_, i) => ws.getRow(n).getCell(i + 1).value ?? null);

    expect(values(head)).toEqual([
      EMP_ID_LABEL, 'Name', 'Department', 'Line', '2\nMo', '3\nTu', '4\nWe',
      'Days', 'Present', 'Absent', 'Leave', 'LOP', 'W/Off', 'Holiday', 'OT Min', 'Late Min', 'Month Status',
    ]);
    // Status row: the letters, then the same totals the list shows.
    expect(values(head + 1)).toEqual([empId(row), 'Asha R', 'Stores', 'Status', 'P', null, 'LOP', 2, 1, 0, 0, 1, 0, 0, 45, 12, 'OPEN']);
    expect(values(head + 2).slice(3, 8)).toEqual(['In', '09:12', null, null, null]);
    expect(values(head + 3).slice(3, 8)).toEqual(['Late', 12, null, null, null]);
    expect(values(head + 4).slice(3, 8)).toEqual(['OT', 45, null, null, null]);
    // Lines not ticked are left out.
    expect(ws.getRow(head + 5).getCell(4).value ?? null).toBeNull();

    // Only the Status row is coloured by letter.
    const fill = (r: number, c: number) => (ws.getRow(r).getCell(c).fill as { fgColor?: { argb?: string } } | undefined)?.fgColor?.argb;
    expect(fill(head + 1, 5)).toBe('FFEAF3DE');
    expect(fill(head + 1, 7)).toBe('FFA32D2D');
    expect(fill(head + 2, 5)).not.toBe('FFEAF3DE');
  });
});
