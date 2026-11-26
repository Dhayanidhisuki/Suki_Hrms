import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { buildRevisionWorkbook, type TemplateRow } from './revisionBulkTemplate';
import { parseRevisionWorkbook } from './revisionBulkParse';
import { COL, ISSUES_COLUMN, TEMPLATE_SHEET } from './revisionBulkTypes';
import type { ReportBrand } from '@/lib/reportBranding';

const brand: ReportBrand = {
  name: 'Acme Pvt Ltd',
  address: '1 Main Road',
  accentColor: '#1F4E78',
  logo: null,
  sukiLogo: null,
  signatoryName: '',
  signatoryTitle: '',
  generatedBy: 'Tester',
};
const base: TemplateRow = {
  empId: 'E001',
  name: 'Arun Kumar',
  department: 'Production',
  designation: 'Supervisor',
  currentGross: 28000,
  revisionType: 'Annual Increment',
  effectiveFrom: new Date(Date.UTC(2026, 3, 1)),
};

describe('buildRevisionWorkbook', () => {
  it('puts the letterhead above the header and Read Me first', async () => {
    const buf = await buildRevisionWorkbook(brand, [base], { title: 'T', subtitle: 'S' });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Read Me First', TEMPLATE_SHEET]);
    const ws = wb.getWorksheet(TEMPLATE_SHEET)!;
    expect(ws.getRow(1).getCell(1).value).toBe('Acme Pvt Ltd');
    expect(ws.getRow(6).getCell(1).value).toBe(COL.empId);
    expect(ws.getRow(7).getCell(1).value).toBe('E001');
    expect(ws.getRow(7).getCell(6).dataValidation?.type).toBe('list');
  });

  it('a filled template reads back through the upload reader', async () => {
    const rows: TemplateRow[] = [
      { ...base, incrementPercent: 10, remarks: 'Appraisal' },
      { ...base, empId: 'E002', name: 'Divya', revisionType: 'Promotion', incrementAmount: 4500 },
      { ...base, empId: 'E003', name: 'Mohan', revisionType: 'Special', revisedGross: 30000 },
      { ...base, empId: 'E004', name: 'No Change' },
    ];
    const parsed = parseRevisionWorkbook(await buildRevisionWorkbook(brand, rows, { title: 'T', subtitle: 'S' }));
    expect(parsed.skippedNoAmount).toBe(1);
    expect(parsed.rows.map((r) => [r.empId, r.revisionType, r.method, r.value, r.effectiveFrom, r.fileCurrentGross])).toEqual([
      ['E001', 'ANNUAL_INCREMENT', 'PERCENTAGE', 10, '2026-04-01', 28000],
      ['E002', 'PROMOTION', 'FIXED_AMOUNT', 4500, '2026-04-01', 28000],
      ['E003', 'SPECIAL', 'REVISED_GROSS', 30000, '2026-04-01', 28000],
    ]);
    expect(parsed.rows[0].remarks).toBe('Appraisal');
  });

  it('the problems file adds a Problems column and still reads back', async () => {
    const buf = await buildRevisionWorkbook(null, [{ ...base, incrementPercent: 5, problems: 'Emp ID E001 is in the file more than once' }], {
      title: 'T',
      subtitle: 'S',
      withProblems: true,
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    const ws = wb.getWorksheet(TEMPLATE_SHEET)!;
    expect(ws.getRow(1).getCell(12).value).toBe(ISSUES_COLUMN);
    expect(ws.getRow(2).getCell(12).value).toMatch(/more than once/);
    expect(parseRevisionWorkbook(buf).rows).toHaveLength(1);
  });
});
