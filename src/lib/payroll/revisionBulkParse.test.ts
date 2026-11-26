import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { parseRevisionWorkbook, readDate, readNumber } from './revisionBulkParse';
import { TEMPLATE_COLUMNS, TEMPLATE_SHEET } from './revisionBulkTypes';

/** A workbook shaped like the branded template: 4 letterhead rows, a gap, the header, then rows. */
function book(rows: unknown[][], opts: { letterhead?: boolean; sheet?: string } = {}): ArrayBuffer {
  const lead = opts.letterhead === false ? [] : [['Acme Pvt Ltd'], ['Address'], ['Salary Revision — Bulk Upload Template'], ['Generated …'], []];
  const ws = XLSX.utils.aoa_to_sheet([...lead, [...TEMPLATE_COLUMNS], ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['How to fill']]), 'Read Me First');
  XLSX.utils.book_append_sheet(wb, ws, opts.sheet ?? TEMPLATE_SHEET);
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
}
//            Emp ID  Name     Dept  Desig  Gross  Type                Inc%  Inc₹   New    Eff           Remarks
const row = (...v: unknown[]) => v;

describe('readNumber / readDate', () => {
  it('reads the usual ways of typing a number', () => {
    expect(readNumber('4,500')).toBe(4500);
    expect(readNumber('₹ 4500')).toBe(4500);
    expect(readNumber('10%')).toBe(10);
    expect(readNumber('')).toBeNull();
    expect(readNumber(null)).toBeNull();
    expect(Number.isNaN(readNumber('ten'))).toBe(true);
  });
  it('reads dates as DD-MM-YYYY, YYYY-MM-DD, 1-Apr-2026 and Excel serials', () => {
    expect(readDate('01-04-2026')).toBe('2026-04-01');
    expect(readDate('1/4/2026')).toBe('2026-04-01');
    expect(readDate('2026-04-01')).toBe('2026-04-01');
    expect(readDate('1-Apr-2026')).toBe('2026-04-01');
    expect(readDate(46113)).toBe('2026-04-01');
    expect(readDate('31-02-2026')).toBe('');
    expect(readDate('soon')).toBe('');
  });
});

describe('parseRevisionWorkbook', () => {
  it('finds the header under the letterhead and reads each method', () => {
    const parsed = parseRevisionWorkbook(
      book([
        row('E001', 'Arun', 'Prod', 'Sup', 28000, 'Annual Increment', 10, null, null, '01-04-2026', 'Appraisal'),
        row('E002', 'Divya', 'Acc', 'Exec', 22500, 'promotion', null, '4,500', null, '01-05-2026', ''),
        row('E003', 'Mohan', 'Stores', 'SK', 18000, 'SPECIAL', null, null, 20000, '2026-04-01', ''),
      ]),
    );
    expect(parsed.skippedNoAmount).toBe(0);
    expect(parsed.rows.map((r) => [r.empId, r.revisionType, r.method, r.value, r.effectiveFrom])).toEqual([
      ['E001', 'ANNUAL_INCREMENT', 'PERCENTAGE', 10, '2026-04-01'],
      ['E002', 'PROMOTION', 'FIXED_AMOUNT', 4500, '2026-05-01'],
      ['E003', 'SPECIAL', 'REVISED_GROSS', 20000, '2026-04-01'],
    ]);
    expect(parsed.rows[0]).toMatchObject({ name: 'Arun', fileCurrentGross: 28000, remarks: 'Appraisal', row: 7 });
  });

  it('skips rows with no amount and blank Emp IDs', () => {
    const parsed = parseRevisionWorkbook(
      book([
        row('E001', 'Arun', '', '', 28000, 'Annual Increment', null, null, null, '01-04-2026', ''),
        row('', '', '', '', null, '', 5, null, null, '', ''),
        row('E002', 'Divya', '', '', 22500, 'Annual Increment', 5, null, null, '01-04-2026', ''),
      ]),
    );
    expect(parsed.rows.map((r) => r.empId)).toEqual(['E002']);
    expect(parsed.skippedNoAmount).toBe(1);
  });

  it('flags two amounts, a bad number, a bad date and an unknown type', () => {
    const parsed = parseRevisionWorkbook(
      book([
        row('E001', '', '', '', 24000, 'Annual Increment', 8, 2000, null, '01-04-2026', ''),
        row('E002', '', '', '', 24000, 'Annual Increment', 'ten', null, null, '01-04-2026', ''),
        row('E003', '', '', '', 24000, 'Bonus', 5, null, null, 'next month', ''),
      ]),
    );
    expect(parsed.rows[0]).toMatchObject({ method: null, value: null });
    expect(parsed.rows[0].readErrors?.[0]).toMatch(/both filled/);
    expect(parsed.rows[1]).toMatchObject({ method: 'PERCENTAGE', value: null });
    expect(parsed.rows[1].readErrors?.[0]).toMatch(/not a number/);
    expect(parsed.rows[2]).toMatchObject({ revisionType: '', effectiveFrom: '' });
    expect(parsed.rows[2].readErrors).toHaveLength(2);
  });

  it('reads a plain sheet without letterhead or the template sheet name', () => {
    const parsed = parseRevisionWorkbook(book([row('E9', '', '', '', null, 'Special', null, null, 30000, '01-06-2026', '')], { letterhead: false, sheet: 'Sheet1' }));
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0].row).toBe(2);
  });

  it('says so when there is no Emp ID column', () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Name', 'Amount']]), 'Sheet1');
    expect(() => parseRevisionWorkbook(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }))).toThrow(/Emp ID/);
  });
});
