/**
 * The two bulk upload sheets, built and read back the way the browser reads
 * them (xlsx, by header): OT, Permission, LOM and Leave balance (2026-11-25).
 */
import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import { buildMusterSheet, buildStyledAttendanceSheet } from '@/lib/attendanceBulkTemplate';

const rowsOf = (wb: XLSX.WorkBook, name: string) => XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: true, blankrows: false });

describe('day-by-day sheet', () => {
  it('carries the new columns, the saved minutes and the leave balance', async () => {
    const buf = await buildStyledAttendanceSheet(
      [
        { empId: 'U5-015', name: 'Vimala H', date: '2026-11-17', shift: 'General', status: 'Present', inTime: '08:30', outTime: '18:00', leaveBalance: 'CL 3 · SL 2.5', otMinutes: 60, permissionMinutes: 30, lomMinutes: 0, remarks: 'ok' },
        { empId: 'U5-015', name: 'Vimala H', date: '2026-11-18', status: '' },
      ],
      ['Casual Leave'], 'Nov 2026', ['General'],
    );
    const rows = rowsOf(XLSX.read(buf, { type: 'array' }), 'Attendance');
    expect(rows[0]).toEqual(['Emp ID', 'Name', 'Date', 'Leave balance', 'Shift', 'Status', 'In', 'Out', 'OT (min)', 'Permission (min)', 'LOM (min)', 'Leave type', 'Half day', 'Remarks']);
    const col = (h: string) => (rows[0] as string[]).indexOf(h);
    expect(rows[1][col('Leave balance')]).toBe('CL 3 · SL 2.5');
    expect(rows[1][col('OT (min)')]).toBe(60);
    expect(rows[1][col('Permission (min)')]).toBe(30);
    expect(rows[1][col('LOM (min)')] ?? null).toBeNull(); // 0 is left blank
    expect(rows[1][col('Remarks')]).toBe('ok');

    // Each drop-down / check sits on its own column.
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as ArrayBuffer);
    const ws = wb.getWorksheet('Attendance')!;
    const dv = (h: string) => ws.getCell(2, col(h) + 1).dataValidation as ExcelJS.DataValidation | undefined;
    expect(dv('Status')?.formulae?.[0]).toContain('Present');
    expect(dv('OT (min)')).toMatchObject({ type: 'whole' });
    expect(dv('LOM (min)')).toMatchObject({ type: 'whole' });
    expect(dv('Half day')?.formulae?.[0]).toBe('"Yes,No"');
    expect(String(dv('Shift')?.formulae?.[0])).toContain('$B$1');
    expect(String(dv('Leave type')?.formulae?.[0])).toContain('$A$1');
    expect(dv('Remarks')).toBeUndefined();
  });
});

describe('muster sheet', () => {
  it('has the leave balance and the month’s OT, Permission and LOM before Remarks', async () => {
    const buf = await buildMusterSheet({
      year: 2026, month: 11, heading: 'Nov 2026',
      rows: [{ empId: 'U5-015', name: 'Vimala H', shift: 'General', cells: Array(30).fill('P'), offDays: [1, 8], leaveBalance: 'CL 3', otTotal: 330, permissionTotal: 30, lomTotal: 0 }],
      statusCodes: [{ code: 'P', label: 'Present' }], leaves: [], shifts: ['General'],
    });
    const wb = XLSX.read(buf, { type: 'array' });
    expect(wb.SheetNames).toEqual(['Muster', 'Read me', 'Lists']);
    const muster = rowsOf(wb, 'Muster');
    const head = muster[0] as unknown[];
    expect(head.slice(0, 4)).toEqual(['Emp ID', 'Name', 'Leave balance', 'Shift']);
    expect((muster[2] as unknown[]).slice(0, 5)).toEqual(['U5-015', 'Vimala H', 'CL 3', 'General', 'P']);
    expect(head.filter((v) => typeof v === 'number')).toHaveLength(30);
    expect(head.slice(34, 38)).toEqual(['OT (hours)', 'Permission (min)', 'LOM (min)', 'Remarks']);
    expect((muster[2] as unknown[]).slice(34, 36)).toEqual([5.5, 30]);
    expect((muster[2] as unknown[])[36] ?? null).toBeNull();
    // As downloaded, hidden: how the upload knows what was changed.
    expect(head.slice(38)).toEqual(['as downloaded: OT (hours)', 'as downloaded: Permission (min)', 'as downloaded: LOM (min)']);
    expect((muster[2] as unknown[]).slice(38, 40)).toEqual([5.5, 30]);

    const x = new ExcelJS.Workbook();
    await x.xlsx.load(buf as ArrayBuffer);
    const ws = x.getWorksheet('Muster')!;
    expect(ws.getCell('AI3').dataValidation).toMatchObject({ type: 'decimal' });
    expect(ws.getCell('AK3').dataValidation).toMatchObject({ type: 'whole' });
    expect(ws.getColumn('AM').hidden).toBe(true);
  });
});
