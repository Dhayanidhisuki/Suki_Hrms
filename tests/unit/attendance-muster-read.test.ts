/**
 * A filled Muster sheet, read back: the month's OT / Permission / LOM totals go
 * on the worked days (2026-11-25). Sheets are built by the app's own builder.
 */
import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { buildMusterSheet } from '@/lib/attendanceBulkTemplate';
import { readMuster, type BulkItem, type MusterTemplateRow } from '@/lib/attendanceMusterRead';

const DATES = Array.from({ length: 31 }, (_, i) => `2026-10-${String(i + 1).padStart(2, '0')}`);
const SUNDAYS = [4, 11, 18, 25];
const HOLIDAYS = [2, 20];
const WORK = Array.from({ length: 31 }, (_, i) => i + 1).filter((d) => !SUNDAYS.includes(d) && !HOLIDAYS.includes(d));
const zeros = () => DATES.map(() => 0 as number | null);

/** An October month: the first `worked` working days present, a half day after, the rest absent. */
const month = (empId: string, worked: number, over: Partial<MusterTemplateRow> = {}): MusterTemplateRow => ({
  empId, name: empId, shift: 'General', otMinutes: zeros(), permissionMinutes: zeros(), lomMinutes: zeros(),
  cells: DATES.map((_, i) => {
    const d = i + 1;
    if (SUNDAYS.includes(d)) return 'WO';
    if (HOLIDAYS.includes(d)) return 'HO';
    const n = WORK.indexOf(d);
    return n < Math.floor(worked) ? 'P' : n < worked ? 'HD' : 'A';
  }),
  ...over,
});

async function sheet(rows: MusterTemplateRow[], type: (r: unknown[][]) => void) {
  const sum = (a?: (number | null)[]) => (a ?? []).reduce<number>((t, v) => t + (v ?? 0), 0);
  const buf = await buildMusterSheet({
    year: 2026, month: 10, dates: DATES, heading: 'Oct', statusCodes: [], leaves: [], shifts: [],
    rows: rows.map((r) => ({ ...r, otTotal: sum(r.otMinutes), permissionTotal: sum(r.permissionMinutes), lomTotal: sum(r.lomMinutes) })),
  });
  const out = XLSX.utils.sheet_to_json<unknown[]>(XLSX.read(buf, { type: 'array' }).Sheets['Muster'], { header: 1, raw: true, blankrows: false });
  type(out);
  return readMuster(out, [], [], { year: 2026, month: 10, dates: DATES }, rows);
}
const COL = { ot: 35, permission: 36, lom: 37 };
const typedOf = (items: BulkItem[], empId: string, field: string) =>
  items.filter((i) => i.employeeCode === empId && i[field] !== undefined).map((i) => Number(i[field]));
const total = (a: number[]) => a.reduce((t, v) => t + v, 0);

beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-25T06:00:00Z')); });
afterAll(() => { vi.useRealTimers(); });

describe('monthly totals', () => {
  it('a sheet uploaded as downloaded types nothing', async () => {
    const saved = [month('U5-015', 25, { otMinutes: zeros().map((_, i) => (i === 4 ? 100 : 0)) })]; // 1.67 h
    const { items, problems } = await sheet(saved, () => {});
    expect(problems).toEqual([]);
    expect(items.every((i) => i.ot === undefined && i.permission === undefined && i.lom === undefined)).toBe(true);
  });

  // The client's October sheet: Emp, working days, OT hours.
  const OCTOBER: [string, number, number][] = [
    ['2', 21, 5.5], ['5', 23, 10], ['6', 23, 8], ['7', 23, 10], ['14', 22.5, 10], ['15', 25, 11], ['17', 23.5, 7], ['19', 20.5, 24], ['23', 23, 10], ['25', 23, 6],
    ['29', 19, 8], ['41', 24, 5], ['42', 23, 8], ['57', 24, 10], ['58', 20.5, 12], ['60', 24.5, 10], ['61', 24, 8], ['65', 23, 8], ['67', 25, 28], ['70', 24, 6],
    ['77', 22.5, 32], ['80', 16, 5], ['82', 8, 3], ['83', 23, 18], ['88', 21, 6], ['92', 23, 4], ['94', 24, 10], ['95', 21, 19], ['96', 24, 10],
    ['112', 24, 23], ['118', 23, 7], ['215', 23, 12], ['223', 23.5, 5], ['224', 21.5, 10],
  ];
  it('every OT total of the client’s October sheet lands exactly, in half hours, on present days only', async () => {
    const saved = OCTOBER.map(([e, d]) => month(e, d));
    const { items, problems } = await sheet(saved, (r) => OCTOBER.forEach(([, , ot], i) => { r[2 + i][COL.ot] = ot; }));
    expect(problems).toEqual([]);
    for (const [e, d, ot] of OCTOBER) {
      const typed = typedOf(items, e, 'ot');
      expect(total(typed)).toBe(ot * 60);
      expect(typed.every((v) => v % 30 === 0 && v <= 120)).toBe(true);
      expect(typed.length).toBeLessThanOrEqual(Math.floor(d));
      const onDays = items.filter((i) => i.employeeCode === e && i.ot !== undefined).map((i) => i.status);
      expect(onDays.every((s) => s === 'Present')).toBe(true);
    }
    expect(total(OCTOBER.map(([e]) => total(typedOf(items, e, 'ot'))))).toBe(368.5 * 60);
  });

  it('a raised total keeps the real days and adds the difference', async () => {
    const saved = [month('U5-015', 25, { otMinutes: zeros().map((_, i) => (i === 9 ? 90 : 0)) })]; // 10 Oct: 1.5 h
    const { items } = await sheet(saved, (r) => { r[2][COL.ot] = 3; });
    expect(total(typedOf(items, 'U5-015', 'ot'))).toBe(90); // the other 90; 10 Oct is not touched
    expect(items.find((i) => i.date === '10-10-2026')?.ot).toBeUndefined();
  });

  it('permission goes to the late days first; LOM decides every late day', async () => {
    const late = zeros().map((_, i) => (i === 6 ? 40 : i === 12 ? 20 : 0)); // 7 and 13 Oct
    const p = await sheet([month('U5-015', 25, { lomMinutes: late })], (r) => { r[2][COL.permission] = 30; });
    expect(p.items.filter((i) => i.permission !== undefined)).toMatchObject([{ date: '07-10-2026', permission: '30' }]);

    const l = await sheet([month('U5-015', 25, { lomMinutes: late })], (r) => { r[2][COL.lom] = 45; });
    expect(l.items.filter((i) => i.lom !== undefined)).toMatchObject([
      { date: '07-10-2026', lom: '40', decideLom: true }, { date: '13-10-2026', lom: '5', decideLom: true },
    ]);
    const none = await sheet([month('U5-015', 25, { lomMinutes: late })], (r) => { r[2][COL.lom] = 0; });
    expect(none.items.filter((i) => i.lom !== undefined).map((i) => i.lom)).toEqual(['0', '0']);
  });

  it('days after today never get it, and a day changed to Absent in the same sheet does not either', async () => {
    vi.setSystemTime(new Date('2026-10-03T06:00:00Z'));
    const { items } = await sheet([month('U5-015', 25)], (r) => { r[2][COL.ot] = 1; r[2][4] = 'A'; }); // 1 Oct → Absent
    expect(items.filter((i) => i.ot !== undefined)).toMatchObject([{ date: '03-10-2026', ot: '60' }]);
    vi.setSystemTime(new Date('2026-11-25T06:00:00Z'));
  });

  it('says what it could not read and goes on with the rest', async () => {
    const { items, problems } = await sheet([month('A1', 25), month('A2', 0), month('A3', 25)], (r) => {
      r[2][COL.ot] = 'ten';
      r[3][COL.ot] = 4;
      r[4][COL.ot] = 2;
    });
    expect(problems[0]).toMatch(/A1.*"ten" not understood/);
    expect(problems[1]).toMatch(/A2.*no worked day/);
    expect(total(typedOf(items, 'A3', 'ot'))).toBe(120);
  });

  it('a sheet downloaded with the per-day tabs is still read by its tabs', async () => {
    const saved = [month('U5-015', 25)];
    const head = ['Emp ID', 'Name', ...DATES.map((d) => Math.round(Date.parse(`${d}T00:00:00Z`) / 86400000) + 25569)];
    const buf = [['Emp ID', 'Name', 'Leave balance', 'Shift', ...head.slice(2), 'Remarks'], [], ['U5-015', 'V', '', 'General', ...saved[0].cells]];
    const { items } = readMuster(buf, [{ field: 'ot', rows: [head, [], ['U5-015', 'V', null, null, 60]] }], [], { year: 2026, month: 10, dates: DATES }, saved);
    expect(items.filter((i) => i.ot !== undefined)).toMatchObject([{ date: '03-10-2026', ot: '60' }]);
  });
});
