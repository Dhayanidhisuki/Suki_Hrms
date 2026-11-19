/**
 * The report workbook builder used by every client-side Excel export.
 * No brand can be fetched in the test runner, so these cover the unbranded
 * path plus the multi-sheet book and the object-rows helper.
 */
import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { objectRowsToTable, reportXlsxBookBlob } from './reportXlsx';

describe('objectRowsToTable', () => {
  it('takes columns in first-seen order and turns booleans / dates into text', () => {
    const t = objectRowsToTable([
      { Name: 'One', Active: true },
      { Name: 'Two', Joined: new Date('2026-01-02T00:00:00Z'), Active: false },
    ]);
    expect(t.headers).toEqual(['Name', 'Active', 'Joined']);
    expect(t.rows).toEqual([
      ['One', 'Yes', null],
      ['Two', 'No', '2026-01-02T00:00:00.000Z'],
    ]);
  });
});

describe('reportXlsxBookBlob', () => {
  it('writes one formatted sheet per entry with unique tab names', async () => {
    const blob = await reportXlsxBookBlob([
      { headers: ['Emp ID', 'Days'], rows: [['E1', 2]], meta: { title: 'Leave Applications', subtitle: 'November 2026' } },
      { headers: ['Emp ID', 'Closing'], rows: [['E1', 4]], meta: { title: 'Leave Applications' } },
    ]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await blob.arrayBuffer());
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Leave Applications', 'Leave Applications (2)']);
    const ws = wb.worksheets[0];
    expect(String(ws.getRow(1).getCell(1).value)).toBe('Leave Applications');
    expect(String(ws.getRow(5).getCell(1).value)).toBe('Emp ID');
    expect(ws.getRow(6).getCell(2).value).toBe(2);
  });
});
