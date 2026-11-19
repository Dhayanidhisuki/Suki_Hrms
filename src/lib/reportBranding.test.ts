/**
 * The branded report workbook: letterhead rows, logos, signature lines and the
 * system-generated note. Pure — builds workbooks in memory, no database.
 */

import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { BRAND_HEADER_ROWS, BRAND_MIN_WIDTH_PX, brandPlainSheet, colPx, drawBrandFooter, drawBrandHeader, imageSize, widenForBrand, type ReportBrand } from './reportBranding';
import { buildStyledWorkbook } from './payroll/incentiveWorkbook';

/** A 1×1 transparent PNG. */
const PNG_1X1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const brand = (over: Partial<ReportBrand> = {}): ReportBrand => ({
  name: 'Example Industries Pvt Ltd',
  address: '12 Sample Street, Chennai - 600001',
  accentColor: '#1F3673',
  logo: { base64: PNG_1X1, extension: 'png', width: 300, height: 100 },
  sukiLogo: { base64: PNG_1X1, extension: 'png', width: 360, height: 120 },
  signatoryName: 'A. Signatory',
  signatoryTitle: 'HR Manager',
  generatedBy: 'Test User',
  ...over,
});

const cellText = (ws: ExcelJS.Worksheet, row: number, col = 1) => String(ws.getRow(row).getCell(col).value ?? '');

function allText(ws: ExcelJS.Worksheet): string[] {
  const out: string[] = [];
  ws.eachRow((row) => row.eachCell((c) => { if (typeof c.value === 'string' && c.value) out.push(c.value); }));
  return out;
}

describe('imageSize', () => {
  it('reads a PNG header', () => {
    expect(imageSize(new Uint8Array(Buffer.from(PNG_1X1, 'base64')))).toEqual({ width: 1, height: 1, extension: 'png' });
  });

  it('reads a JPEG frame header', () => {
    // SOI, APP0 (length 4), SOF0 with height 0x0102 and width 0x0304.
    const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0x02, 0x03, 0x04, 0x03, 0x00]);
    expect(imageSize(jpg)).toEqual({ width: 0x0304, height: 0x0102, extension: 'jpeg' });
  });

  it('returns null for anything else', () => {
    expect(imageSize(new Uint8Array([1, 2, 3, 4]))).toBeNull();
  });
});

describe('drawBrandHeader / drawBrandFooter', () => {
  it('writes company, address, title and period in rows 1–4 and adds both logos', () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('R');
    ws.columns = Array.from({ length: 8 }, () => ({ width: 14 }));
    drawBrandHeader(wb, ws, brand(), { width: 8, title: 'Salary Report', subtitle: 'October 2026' });

    expect(cellText(ws, 1)).toBe('Example Industries Pvt Ltd');
    expect(cellText(ws, 2)).toBe('12 Sample Street, Chennai - 600001');
    expect(cellText(ws, 3)).toBe('Salary Report');
    expect(cellText(ws, 4)).toBe('October 2026');
    expect(BRAND_HEADER_ROWS).toBe(4);
    const images = ws.getImages();
    expect(images).toHaveLength(2);
    // Client logo starts in the first column, the Suki mark in the last one.
    const cols = images.map((i) => Math.floor(i.range.tl.col)).sort((a, b) => a - b);
    expect(cols[0]).toBe(0);
    expect(cols[1]).toBe(7);
  });

  it('leaves a logo out when the company has none', () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('R');
    ws.columns = [{ width: 30 }, { width: 30 }, { width: 30 }];
    drawBrandHeader(wb, ws, brand({ logo: null }), { width: 3, title: 'T' });
    expect(ws.getImages()).toHaveLength(1);
  });

  it('widens a narrow sheet so the logos clear the text', () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('R');
    ws.columns = [{ width: 10 }, { width: 10 }];
    widenForBrand(ws, 2);
    const total = colPx(ws.getColumn(1).width) + colPx(ws.getColumn(2).width);
    expect(total).toBeGreaterThanOrEqual(BRAND_MIN_WIDTH_PX - 10);
  });

  it('prints three signature lines, the signatory and the system-generated note', () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('R');
    ws.columns = Array.from({ length: 9 }, () => ({ width: 12 }));
    const last = drawBrandFooter(ws, brand(), { afterRow: 20, width: 9 });
    const text = allText(ws);
    expect(text).toContain('Prepared by');
    expect(text).toContain('Checked by');
    expect(text).toContain('HR Manager');
    expect(text).toContain('A. Signatory');
    const note = text.find((t) => t.startsWith('This is a system generated report, generated on '));
    expect(note).toBeTruthy();
    expect(note).toContain('by Test User');
    expect(last).toBeGreaterThan(22);
  });

  it('stacks the signature lines on a two-column sheet', () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('R');
    ws.columns = [{ width: 40 }, { width: 40 }];
    drawBrandFooter(ws, brand({ signatoryName: '', signatoryTitle: '', generatedBy: '' }), { afterRow: 5, width: 2 });
    const text = allText(ws);
    expect(text).toContain('Prepared by');
    expect(text).toContain('Authorised Signatory');
    expect(text.some((t) => t.includes(' by '))).toBe(false);
  });
});

describe('buildStyledWorkbook with a brand', () => {
  const spec = {
    name: 'Salary Export',
    titleRows: [['SALARY REGISTER'], ['October 2026']],
    header: ['Emp ID', 'Employee Name', 'Department', 'Gross', 'Net'],
    rows: [['E1', 'One', 'Production', 100, 90], ['E2', 'Two', 'Quality', 200, 180]],
    totalRow: ['TOTAL', '', '', 300, 270],
    widths: [10, 24, 16, 12, 12],
    numericColumns: [3, 4],
  };

  it('puts the letterhead first and the table header on row 6', async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await buildStyledWorkbook(spec, brand()));
    const ws = wb.worksheets[0];
    expect(cellText(ws, 1)).toBe('Example Industries Pvt Ltd');
    expect(cellText(ws, 3)).toBe('SALARY REGISTER');
    expect(cellText(ws, 4)).toBe('October 2026');
    expect(cellText(ws, 6)).toBe('Emp ID');
    expect(cellText(ws, 7)).toBe('E1');
    expect(cellText(ws, 9)).toBe('TOTAL');
    expect(ws.getImages()).toHaveLength(2);
    expect(allText(ws).some((t) => t.startsWith('This is a system generated report'))).toBe(true);
  });

  it('keeps the old title rows when no brand is given', async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await buildStyledWorkbook(spec));
    const ws = wb.worksheets[0];
    expect(cellText(ws, 1)).toBe('SALARY REGISTER');
    expect(cellText(ws, 3)).toBe('Emp ID');
    expect(ws.getImages()).toHaveLength(0);
    expect(allText(ws).some((t) => t.startsWith('This is a system generated report'))).toBe(false);
  });
});

describe('brandPlainSheet', () => {
  it('pushes a plain sheet under the letterhead, styles its header row and adds the footer', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Leave Summary');
    ws.addRow(['Year', 'Leave Name', 'Closing']);
    ws.addRow([2026, 'Casual Leave', 4.5]);
    ws.addRow([2026, 'Sick Leave', 6]);
    brandPlainSheet(wb, ws, brand(), { title: 'Leave Summary', subtitle: 'E1 · One' });

    const back = new ExcelJS.Workbook();
    await back.xlsx.load(await wb.xlsx.writeBuffer());
    const s = back.worksheets[0];
    expect(cellText(s, 1)).toBe('Example Industries Pvt Ltd');
    expect(cellText(s, 3)).toBe('Leave Summary');
    expect(cellText(s, 4)).toBe('E1 · One');
    expect(cellText(s, 6)).toBe('Year');
    expect(s.getRow(6).getCell(1).font?.bold).toBe(true);
    expect(cellText(s, 7, 2)).toBe('Casual Leave');
    expect(s.getRow(8).getCell(3).value).toBe(6);
    expect(s.getImages()).toHaveLength(2);
    expect(allText(s)).toContain('Prepared by');
    expect(allText(s).some((t) => t.startsWith('This is a system generated report'))).toBe(true);
  });

  it('leaves the first row plain for a key/value sheet', () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Info');
    ws.addRow(['Name', 'One']);
    brandPlainSheet(wb, ws, brand(), { title: 'Info', headerRow: false });
    expect(cellText(ws, 6)).toBe('Name');
    expect(ws.getRow(6).getCell(1).font?.bold).toBeFalsy();
  });
});
