import { describe, expect, it } from 'vitest';
import { arrangeIndexes, arrangeObjects, arrangeSheet, arrangeTable, type ScreenTable } from './reportExportOrder';

const screen = (visible: string[], extra: Partial<ScreenTable> = {}): ScreenTable => ({
  title: 'Register',
  visible,
  hidden: [],
  moved: true,
  ...extra,
});

describe('arrangeIndexes', () => {
  it('leaves the file alone when no screen table matches', () => {
    expect(arrangeIndexes(['A', 'B', 'C'], [screen(['X', 'Y'])])).toBeNull();
    expect(arrangeIndexes(['A', 'B', 'C'], [])).toBeNull();
  });

  it('follows the screen order, ignoring case and punctuation', () => {
    const t = arrangeTable(['Emp ID', 'Name', 'Gross'], [['E1', 'Asha', 100]], [screen(['gross', 'emp id', 'NAME'])]);
    expect(t.headers).toEqual(['Gross', 'Emp ID', 'Name']);
    expect(t.rows).toEqual([[100, 'E1', 'Asha']]);
  });

  it('keeps file-only columns next to the column on their left; leading ones stay first', () => {
    // "Sl No" leads; "Remark" travels with "Gross".
    const order = arrangeIndexes(['Sl No', 'Name', 'Gross', 'Remark', 'Net'], [screen(['Net', 'Gross', 'Name'])]);
    expect(order).toEqual([0, 4, 2, 3, 1]);
  });

  it('drops only the columns the user hid', () => {
    const t = arrangeTable(['Name', 'Gross', 'Net'], [['Asha', 1, 2]], [screen(['Name', 'Net'], { hidden: ['Gross'] })]);
    expect(t.headers).toEqual(['Name', 'Net']);
    expect(t.rows).toEqual([['Asha', 2]]);
  });

  it('keeps the file order (minus hidden) until the user has moved a column', () => {
    const t = screen(['Name', 'Status', 'Net'], { moved: false, hidden: ['Net'] });
    // File has Status before Name — untouched, only Net dropped.
    expect(arrangeIndexes(['Status', 'Name', 'Net'], [t])).toEqual([0, 1]);
    expect(arrangeIndexes(['Status', 'Name'], [screen(['Name', 'Status'], { moved: false })])).toBeNull();
  });

  it('maps differently named columns through aliases, several to one', () => {
    const order = arrangeIndexes(['Employee', 'From', 'To', 'Net'], [screen(['Net', 'Arrear Period', 'Employee'])], {
      aliases: { From: 'Arrear Period', To: 'Arrear Period' },
    });
    expect(order).toEqual([3, 1, 2, 0]);
  });

  it('matches repeated names in turn (BASIC fixed vs BASIC earned)', () => {
    // Screen shows the earned BASIC (2) first.
    const order = arrangeIndexes(['Name', 'BASIC', 'BASIC'], [screen(['Name', 'BASIC (2)', 'BASIC'])]);
    expect(order).toEqual([0, 2, 1]);
  });

  it('picks the named table when the page has several', () => {
    const apps = screen(['Name', 'Days', 'Emp ID'], { title: 'Leave Applications' });
    const bal = screen(['Emp ID', 'Name', 'Days'], { title: 'Leave Balances' });
    expect(arrangeIndexes(['Emp ID', 'Name', 'Days'], [bal, apps], { table: 'Applications' })).toEqual([1, 2, 0]);
    expect(arrangeIndexes(['Emp ID', 'Name', 'Days'], [bal], { table: 'Applications' })).toBeNull();
  });
});

describe('arrangeObjects', () => {
  it('reorders object keys (Excel sheet columns)', () => {
    const rows = arrangeObjects([{ 'Emp ID': 'E1', Name: 'Asha', Net: 5 }], [screen(['Net', 'Name', 'Emp ID'])]);
    expect(Object.keys(rows[0])).toEqual(['Net', 'Name', 'Emp ID']);
  });
});

describe('arrangeSheet', () => {
  it('moves header, rows, totals, widths and numeric indexes together; TOTAL label stays first', () => {
    const spec = {
      titleRows: [['Company']],
      header: ['Sl No', 'Name', 'Gross', 'Net'],
      rows: [[1, 'Asha', 100, 90]],
      totalRow: ['TOTAL', '', 100, 90],
      widths: [6, 20, 10, 10],
      numericColumns: [2, 3],
      freezeColumns: 2,
    };
    const out = arrangeSheet(spec, [screen(['Net', 'Sl No', 'Name', 'Gross'])]);
    expect(out.header).toEqual(['Net', 'Sl No', 'Name', 'Gross']);
    expect(out.rows).toEqual([[90, 1, 'Asha', 100]]);
    expect(out.widths).toEqual([10, 6, 20, 10]);
    expect(out.numericColumns).toEqual([0, 3]);
    expect(out.freezeColumns).toBe(0);
    expect(out.titleRows).toEqual([['Company']]);
    // Net's total is not blank, so the label can't take its place — it stays with Sl No.
    expect(out.totalRow).toEqual([90, 'TOTAL', '', 100]);
  });

  it('returns the same spec when nothing changes', () => {
    const spec = { header: ['A', 'B'], rows: [[1, 2]] };
    expect(arrangeSheet(spec, [screen(['A', 'B'], { moved: false })])).toBe(spec);
  });
});

describe('screen layout in the URL', () => {
  const t = screen(['Net', 'Name'], { hidden: ['Gross'] });

  it('round-trips through encode → URL → screenTablesFrom', async () => {
    const { encodeScreenTables, screenTablesFrom } = await import('./reportExportOrder');
    const packed = encodeScreenTables([t]);
    const params = new URLSearchParams(`year=2026&cols=${encodeURIComponent(packed)}`);
    expect(screenTablesFrom(params)).toEqual([t]);
  });

  it('sends nothing when no table is customised', async () => {
    const { encodeScreenTables } = await import('./reportExportOrder');
    expect(encodeScreenTables([screen(['A', 'B'], { moved: false })])).toBe('');
  });

  it('ignores a missing, malformed or oversized value', async () => {
    const { screenTablesFrom } = await import('./reportExportOrder');
    expect(screenTablesFrom(new URLSearchParams(''))).toEqual([]);
    expect(screenTablesFrom(new URLSearchParams('cols=not-json'))).toEqual([]);
    expect(screenTablesFrom(new URLSearchParams(`cols=${encodeURIComponent('[{"t":1,"v":[],"h":[]}]')}`))).toEqual([]);
    expect(screenTablesFrom(new URLSearchParams(`cols=${encodeURIComponent('[{"t":"x","v":[5],"h":[]}]')}`))).toEqual([]);
    expect(screenTablesFrom(new URLSearchParams(`cols=${'x'.repeat(9000)}`))).toEqual([]);
  });

  it('arranges PDF column lists by label', async () => {
    const { arrangeList } = await import('./reportExportOrder');
    const cols = [{ label: 'Name', w: 1 }, { label: 'Gross', w: 2 }, { label: 'Net', w: 3 }];
    expect(arrangeList(cols, (c) => c.label, [t]).map((c) => c.label)).toEqual(['Net', 'Name']);
  });
});

describe('arrangeCsv (server CSV arranged in the browser)', () => {
  const t = screen(['Emp ID', 'Employee', 'Net Arrear'], { hidden: ['PF'], moved: false });

  it('finds the header under a title line and drops hidden columns', async () => {
    const { arrangeCsv } = await import('./reportExportOrder');
    const out = arrangeCsv(
      ['Arrear Salary Sheet Report'],
      [
        ['Sl. No', 'Emp ID', 'Employee Name', 'Arr.PF', 'Arr Net Amount'],
        ['1', 'E1', 'Asha', '120', '900'],
        ['TOTAL', '', '', '120'],
      ],
      [t],
      { aliases: { 'Employee Name': 'Employee', 'Arr.PF': 'PF', 'Arr Net Amount': 'Net Arrear' } },
    );
    expect(out.headers).toEqual(['Arrear Salary Sheet Report']);
    expect(out.rows).toEqual([
      ['Sl. No', 'Emp ID', 'Employee Name', 'Arr Net Amount'],
      ['1', 'E1', 'Asha', '900'],
      ['TOTAL', '', '', ''],
    ]);
  });

  it('leaves a file with no matching header unchanged', async () => {
    const { arrangeCsv } = await import('./reportExportOrder');
    const rows = [['Total Headcount', '12'], ['By Department', '']];
    expect(arrangeCsv(['x'], rows, [t])).toEqual({ headers: ['x'], rows });
  });
});
