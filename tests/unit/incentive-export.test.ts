/**
 * Export formatting for the incentive reports.
 *
 * Built on exceljs because the xlsx community build silently drops cell styles
 * and freeze panes on write — a round-trip proved it. These tests read the
 * generated workbook back and assert the styling is genuinely in the file,
 * rather than merely set on an object before writing.
 */

import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import { buildStyledWorkbook, MONEY_FMT, DATE_FMT } from '@/lib/payroll/incentiveWorkbook';
import { buildCsv, csvCell, type Cell } from '@/lib/payroll/incentiveExport';

const spec = {
  name: 'Salary Export',
  titleRows: [['KUN AEROSPACE PVT LTD'], ['ADDRESS LINE'], ['OVERTIME SALARY REGISTER']],
  header: ['Sl No', 'Emp ID', 'Name', 'Date of Joining', 'OT Amount', 'Tot OC Ear'],
  rows: [
    [1, '075', 'Suresh -', new Date('2012-01-21'), 7497.83, 4400],
    [2, '090', 'Divya "D" -', new Date('2012-02-17'), 0, null],
  ] as Cell[][],
  totalRow: ['Total — 2 employee(s)', null, null, null, 7497.83, 4400] as Cell[],
  widths: [6, 10, 24, 14, 12, 12],
  numericColumns: [4, 5],
  dateColumns: [3],
  freezeColumns: 3,
};

/** Write the workbook and read it back, so assertions see the real file. */
async function roundTrip() {
  const buf = await buildStyledWorkbook(spec);
  const wb = new ExcelJS.Workbook();
  // exceljs declares its own `Buffer` interface that does not structurally
  // match Node's, so the cast is a typing quirk of the library, not a doubt
  // about the value.
  await wb.xlsx.load(Buffer.from(buf) as unknown as Parameters<typeof wb.xlsx.load>[0]);
  return wb.getWorksheet('Salary Export')!;
}

describe('styled workbook', () => {
  it('keeps the sheet name and column widths', async () => {
    const ws = await roundTrip();
    expect(ws.name).toBe('Salary Export');
    expect(ws.columns.map((c) => c.width)).toEqual([6, 10, 24, 14, 12, 12]);
  });

  it('freezes below the header and right of the identity columns', async () => {
    const ws = await roundTrip();
    const view = ws.views[0] as { state?: string; xSplit?: number; ySplit?: number };
    expect(view.state).toBe('frozen');
    expect(view.xSplit, 'Sl No / Emp ID / Name stay on screen').toBe(3);
    expect(view.ySplit, 'the header stays on screen').toBe(3 + 1);
  });

  it('gives the header a bold white font on a solid fill', async () => {
    const ws = await roundTrip();
    const cell = ws.getCell(4, 1); // header row, first column
    expect(cell.value).toBe('Sl No');
    expect(cell.font?.bold).toBe(true);
    expect(cell.font?.color?.argb).toBe('FFFFFFFF');
    expect((cell.fill as ExcelJS.FillPattern)?.fgColor?.argb).toBe('FF166534');
    expect(cell.border?.bottom?.style).toBe('medium');
  });

  it('merges every title row across the full table width', async () => {
    const ws = await roundTrip();
    // A merged range reports the same master cell across the row.
    expect(ws.getCell('A1').value).toBe('KUN AEROSPACE PVT LTD');
    expect(ws.getCell('A1').isMerged).toBe(true);
    expect(ws.getCell('F1').master.address).toBe('A1');
    expect(ws.getCell('A1').font?.size).toBe(14);
  });

  it('writes money as a right-aligned number with a display format', async () => {
    const ws = await roundTrip();
    const cell = ws.getCell(5, 5); // first data row, OT Amount
    expect(typeof cell.value, 'must stay numeric so Excel can sum it').toBe('number');
    expect(cell.value).toBe(7497.83);
    expect(cell.numFmt).toBe(MONEY_FMT);
    expect(cell.alignment?.horizontal).toBe('right');
  });

  it('writes a real date, not an ISO string', async () => {
    const ws = await roundTrip();
    const cell = ws.getCell(5, 4);
    expect(cell.value).toBeInstanceOf(Date);
    expect(cell.numFmt).toBe(DATE_FMT);
  });

  it('bands alternate data rows but not the first', async () => {
    const ws = await roundTrip();
    expect((ws.getCell(5, 1).fill as ExcelJS.FillPattern)?.fgColor?.argb).toBeUndefined();
    expect((ws.getCell(6, 1).fill as ExcelJS.FillPattern)?.fgColor?.argb).toBe('FFF9FAFB');
  });

  it('marks the totals row bold with a double rule above it', async () => {
    const ws = await roundTrip();
    const cell = ws.getCell(7, 5);
    expect(cell.font?.bold).toBe(true);
    expect(cell.border?.top?.style).toBe('double');
    expect(cell.numFmt).toBe(MONEY_FMT);
    expect(ws.getCell(7, 1).value).toContain('Total');
  });

  it('puts the autofilter over the header and data, never the titles', async () => {
    const ws = await roundTrip();
    // exceljs normalises the {from,to} form to a range string on read.
    // A4:F6 = the header row plus both data rows, across all six columns —
    // the three title rows above are deliberately excluded.
    expect(ws.autoFilter).toBe('A4:F6');
  });

  it('leaves a blank numeric empty rather than turning the column to text', async () => {
    const ws = await roundTrip();
    const cell = ws.getCell(6, 6); // row 2, Tot OC Ear = null
    expect(cell.value === null || cell.value === undefined).toBe(true);
    expect(typeof ws.getCell(6, 5).value).toBe('number');
  });
});

describe('buildCsv', () => {
  const csv = buildCsv(spec);
  const lines = csv.split('\n');

  it('carries the same titles, header, data and total as the sheet', () => {
    expect(lines).toHaveLength(3 + 1 + 2 + 1);
    expect(lines[3]).toContain('"OT Amount"');
    expect(lines[6]).toContain('"Total — 2 employee(s)"');
  });

  it('escapes embedded quotes instead of corrupting the row', () => {
    expect(lines[5]).toContain('"Divya ""D"" -"');
    expect(csvCell('O"Brien')).toBe('"O""Brien"');
  });

  it('writes dates as ISO, not [object Date]', () => {
    expect(lines[4]).toContain('"2012-01-21"');
    expect(csv).not.toContain('object Date');
  });

  it('renders a null as an empty field', () => {
    expect(lines[5].endsWith('""')).toBe(true);
  });
});
