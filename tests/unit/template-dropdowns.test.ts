/**
 * Bulk-upload templates carry real Excel drop-downs (2026-11-20): build each
 * workbook, read it back with exceljs and check the data validations.
 */
import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import { buildMusterSheet, buildStyledAttendanceSheet } from '@/lib/attendanceBulkTemplate';
import { buildWorkbookWithDropdowns } from '@/lib/xlsxDropdowns';
import { buildStyledEmployeeTemplate } from '@/lib/employee-bulk-template-xlsx';
import { MUSTER_STATUS_CODES, musterLeaveEntries, parseMusterCell } from '@/lib/attendanceMusterCodes';

async function load(buf: ArrayBuffer | ExcelJS.Buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as ArrayBuffer);
  return wb;
}
const validations = (ws: ExcelJS.Worksheet) =>
  (ws as unknown as { dataValidations: { model: Record<string, ExcelJS.DataValidation> } }).dataValidations.model;
/** exceljs reads validations back per cell ("D3") — find the one covering a cell. */
const listAt = (ws: ExcelJS.Worksheet, cell: string) => {
  const model = validations(ws);
  const hit = Object.entries(model).find(([ref]) => ref === cell || ref.split(' ').includes(cell) || (ref.includes(':') && inRange(ref, cell)));
  return hit?.[1];
};
function inRange(range: string, cell: string) {
  const [a, b] = range.split(':');
  const p = (r: string) => { const m = /^([A-Z]+)(\d+)$/.exec(r)!; return { c: m[1].split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0), r: Number(m[2]) }; };
  const [s, e, x] = [p(a), p(b), p(cell)];
  return x.c >= s.c && x.c <= e.c && x.r >= s.r && x.r <= e.r;
}

describe('muster sheet', () => {
  it('has a day-code drop-down on every day cell, a Shift drop-down, and real dates in row 1', async () => {
    const leaves = musterLeaveEntries([{ code: 'CL', name: 'Casual Leave' }]);
    const buf = await buildMusterSheet({
      year: 2026, month: 11, heading: 'November 2026',
      rows: [{ empId: 'E002', name: 'Mangalaraj S', shift: 'General', cells: Array(30).fill('').map((_, i) => (i === 2 ? 'P' : '')), offDays: [1, 8] }],
      statusCodes: MUSTER_STATUS_CODES.map((c) => ({ code: c.code, label: c.label })),
      leaves,
      shifts: ['General', 'Night Shift'],
    });
    const wb = await load(buf);
    const ws = wb.getWorksheet('Muster')!;
    // Emp ID, Name, Leave balance, Shift, then the days.
    expect(listAt(ws, 'E3')?.formulae?.[0]).toMatch(/^Lists!\$A\$1:\$A\$12$/); // 10 day codes + CL + CL/2
    expect(listAt(ws, 'AH3')?.type).toBe('list'); // day 30
    expect(listAt(ws, 'D3')?.formulae?.[0]).toBe('Lists!$B$1:$B$2');
    const lists = wb.getWorksheet('Lists')!;
    expect(lists.state).toBe('hidden');
    expect(lists.getCell('K1').value).toBeNull();
    expect([lists.getCell('A1').value, lists.getCell('A11').value, lists.getCell('A12').value]).toEqual(['P', 'CL', 'CL/2']);

    // Read back the way the upload does (SheetJS, raw): row 1 dates come back as Excel serials.
    const x = XLSX.read(new Uint8Array(buf as ArrayBuffer), { type: 'array' });
    const rows = XLSX.utils.sheet_to_json<unknown[]>(x.Sheets['Muster'], { header: 1, raw: true, blankrows: false });
    const firstDay = rows[0][4] as number;
    expect(new Date(Math.round((firstDay - 25569) * 86400000)).toISOString().slice(0, 10)).toBe('2026-11-01');
    expect(rows[2][0]).toBe('E002');
    expect(parseMusterCell(rows[2][6], leaves)).toEqual({ status: 'Present' });
  });
});

describe('day-by-day attendance sheet', () => {
  it('Shift is now an editable drop-down from the Shift master', async () => {
    const buf = await buildStyledAttendanceSheet([{ empId: 'E002', name: 'M', date: '2026-11-03', status: 'Present' }], ['Casual Leave'], 'Nov', ['General']);
    const ws = (await load(buf)).getWorksheet('Attendance')!;
    // Emp ID, Name, Date, Leave balance, Shift, Status.
    expect(listAt(ws, 'E2')?.formulae?.[0]).toBe('Lists!$B$1:$B$1');
    expect(listAt(ws, 'F2')?.type).toBe('list');
  });
});

describe('generic template converter', () => {
  it('adds lists from fixed values and from a reference sheet column', async () => {
    const buf = await buildWorkbookWithDropdowns(
      [
        { name: 'Ad-hoc Lines', rows: [['Emp ID', 'Component Code', 'Amount'], ['E002', 'DM', 500]] },
        { name: 'Valid Component Codes', rows: [['Component Code', 'Name'], ['DM', 'Double machine'], ['AB', 'Attendance bonus']] },
      ],
      [
        { sheet: 'Ad-hoc Lines', header: 'Component Code', source: { sheet: 'Valid Component Codes', header: 'Component Code' } },
        { sheet: 'Ad-hoc Lines', header: 'Emp ID', values: ['E002', 'E075', 'E002'] },
        { sheet: 'Ad-hoc Lines', header: 'No such column', values: ['x'] },
      ],
    );
    const wb = await load(buf);
    const ws = wb.getWorksheet('Ad-hoc Lines')!;
    expect(listAt(ws, 'B2')?.formulae?.[0]).toBe("'Valid Component Codes'!$A$2:$A$3");
    expect(listAt(ws, 'A2')?.formulae?.[0]).toBe('Lists!$A$1:$A$2');
    expect(listAt(ws, 'C2')).toBeUndefined();
    expect(ws.getCell('C2').value).toBe(500);
  });
});

describe('employee template', () => {
  it('master columns pick from Reference Lists; Yes/No columns get Yes/No', async () => {
    const buf = await buildStyledEmployeeTemplate([
      ['Company', 'Suki'],
      ['Unit / Branch', 'Hosur'],
      ['Department', 'Sales', 'HR'],
      ['Designation', 'Manager'],
    ]);
    const wb = await load(buf);
    const basic = wb.getWorksheet('Basic')!;
    const header = (basic.getRow(1).values as unknown[]).map((v) => String(v ?? ''));
    const col = (h: string) => basic.getColumn(header.indexOf(h)).letter;
    expect(listAt(basic, `${col('Department')}2`)?.formulae?.[0]).toBe("'Reference Lists'!$C$2:$C$3");
    expect(listAt(basic, `${col('Company')}5`)?.formulae?.[0]).toBe("'Reference Lists'!$A$2:$A$2");
    expect(listAt(basic, `${col('Grade')}2`)).toBeUndefined(); // no Grade list given → no drop-down
    const job = wb.getWorksheet('Job Profile')!;
    const jh = (job.getRow(1).values as unknown[]).map((v) => String(v ?? ''));
    expect(listAt(job, `${job.getColumn(jh.indexOf('PF Applicable (Yes/No)')).letter}2`)?.formulae?.[0]).toBe('"Yes,No"');
  });
});
