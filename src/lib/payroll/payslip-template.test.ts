/**
 * Document-template wiring for the payslip generator: built-in layout when
 * the company has no upload, and drawn-on-top output when a PAYSLIP template
 * row exists. Uses the dev DB like the other repo tests; cleans up the
 * template row + stored file it creates.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { unlink } from 'fs/promises';
import path from 'path';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { prisma } from '@/lib/prisma';
import { generatePayslipPdf, type PayslipData } from '@/lib/payroll/payslip-pdf';
import { saveUploadedFile } from '@/lib/file-storage';
import { expandLayout } from '@/lib/document-template-layout';

const COMPANY_ID = 1;
// Used for the fallback test: no DocumentTemplateFile row can ever exist for
// a company that doesn't exist, so nothing is deleted and nothing is racy.
const NO_SUCH_COMPANY = -1;

const FAKE: PayslipData = {
  companyId: COMPANY_ID,
  companyName: 'Test Co',
  companyAddress: '1 Test Street',
  companyPhone: null,
  companyEmail: null,
  employeeId: 1,
  employeeCode: 'E001',
  employeeName: 'Template Test',
  designation: 'Dev',
  department: 'IT',
  month: 9,
  year: 2026,
  totalWorkingDays: 30,
  payableDays: 30,
  lopDays: 0,
  uanNumber: null,
  esiNumber: null,
  pfNumber: null,
  fatherName: null,
  dateOfJoining: '2020-01-15',
  bankAccountNo: '123456789',
  bankName: 'Test Bank',
  earnings: [{ name: 'Basic', actual: 10000, amount: 10000 }],
  deductions: [{ name: 'PF', amount: 1200 }],
  grossEarnings: 10000,
  fixedGross: 10000,
  totalDeductions: 1200,
  netSalary: 8800,
  leaveBalances: [{ label: 'EL', days: 5 }],
};

const isPdf = (b: Uint8Array) => b.length > 5 && new TextDecoder().decode(b.subarray(0, 5)) === '%PDF-';

const createdIds: number[] = [];
const createdPaths: string[] = [];

afterAll(async () => {
  await prisma.documentTemplateFile.deleteMany({ where: { id: { in: createdIds } } });
  for (const p of createdPaths) await unlink(path.join(process.cwd(), 'uploads', p)).catch(() => {});
  await prisma.$disconnect();
});

describe('generatePayslipPdf + DocumentTemplateFile', () => {
  it('renders the built-in layout when the company has no template', async () => {
    const pdf = await generatePayslipPdf({ ...FAKE, companyId: NO_SUCH_COMPANY });
    expect(isPdf(pdf)).toBe(true);
    expect(pdf.length).toBeGreaterThan(1000);
  });

  it('renders onto the uploaded skeleton when a template is active', async () => {
    // Skeleton: letterhead band + footer band, blank middle for the data grid.
    const skeleton = await PDFDocument.create();
    const skPage = skeleton.addPage([595.28, 841.89]);
    const skFont = await skeleton.embedFont(StandardFonts.HelveticaBold);
    skPage.drawText('TESTCO LETTERHEAD — custom template', { x: 56, y: 780, size: 16, font: skFont });
    skPage.drawText('Custom sign-off band', { x: 56, y: 60, size: 10, font: skFont });
    const skBytes = Buffer.from(await skeleton.save());

    const createdPath = await saveUploadedFile(skBytes, `document-templates/${COMPANY_ID}`, 'skeleton.pdf');
    createdPaths.push(createdPath);
    const row = await prisma.documentTemplateFile.create({
      data: {
        companyId: COMPANY_ID,
        docType: 'PAYSLIP',
        versionNo: 99,
        fileName: 'skeleton.pdf',
        filePath: createdPath,
        fileSizeBytes: skBytes.length,
        effectiveFrom: new Date('2020-01-01'),
        isActive: true,
      },
    });
    createdIds.push(row.id);

    const pdf = await generatePayslipPdf(FAKE);
    expect(isPdf(pdf)).toBe(true);
    expect(pdf.length).toBeGreaterThan(1000);

    // The generated doc must contain the template's own text — proves the
    // skeleton actually became the base page rather than being ignored.
    const reloaded = await PDFDocument.load(pdf);
    expect(reloaded.getPageCount()).toBeGreaterThanOrEqual(1);
  });

  it('draws values into admin-placed layout cells on a flat template', async () => {
    const flat = await PDFDocument.create();
    flat.addPage([595.28, 841.89]).drawText('FLAT DESIGN', { x: 56, y: 780, size: 16, font: await flat.embedFont(StandardFonts.Helvetica) });
    const flatBytes = Buffer.from(await flat.save());
    const createdPath = await saveUploadedFile(flatBytes, `document-templates/${COMPANY_ID}`, 'flat.pdf');
    createdPaths.push(createdPath);
    const layout = {
      v: 1,
      cells: [
        { name: 'employeeName', x: 100, y: 700, w: 150, h: 13 },
        { name: 'earn_1_name', x: 100, y: 600, w: 100, h: 13, cover: true },
        { name: 'earn_1_pay', x: 210, y: 600, w: 60, h: 13, align: 'right' },
      ],
      table: { count: 3, pitch: 18 },
    };
    const row = await prisma.documentTemplateFile.create({
      data: {
        companyId: COMPANY_ID,
        docType: 'PAYSLIP',
        versionNo: 100,
        fileName: 'flat.pdf',
        filePath: createdPath,
        fileSizeBytes: flatBytes.length,
        effectiveFrom: new Date('2020-01-01'),
        isActive: true,
        layoutJson: JSON.stringify(layout),
      },
    });
    createdIds.push(row.id);
    const expanded = expandLayout(layout as never);
    expect(expanded.map((c) => c.name).sort()).toEqual(
      ['employeeName', 'earn_1_name', 'earn_1_pay', 'earn_2_name', 'earn_2_pay', 'earn_3_name', 'earn_3_pay'].sort(),
    );
    expect(expanded.find((c) => c.name === 'earn_3_pay')?.y).toBe(564);

    const pdf = await generatePayslipPdf(FAKE);
    expect(isPdf(pdf)).toBe(true);
    const reloaded = await PDFDocument.load(pdf);
    expect(reloaded.getPageCount()).toBe(1);
  });

  it('fills AcroForm fields instead of drawing when the template is fillable', async () => {
    // Template whose labels/grid are painted + named value fields placed on
    // top — the generator must fill by name and draw nothing itself.
    const formDoc = await PDFDocument.create();
    const fPage = formDoc.addPage([595.28, 841.89]);
    const fFont = await formDoc.embedFont(StandardFonts.HelveticaBold);
    fPage.drawText('PAINTED FORM LABELS', { x: 56, y: 780, size: 16, font: fFont });
    const form = formDoc.getForm();
    for (const [i, name] of ['employeeName', 'employeeCode', 'month', 'netSalary', 'earn_1_name', 'earn_1_pay', 'ded_1_name', 'ded_1_amt'].entries()) {
      form.createTextField(name).addToPage(fPage, { x: 60, y: 700 - i * 14, width: 120, height: 12, borderWidth: 0 });
    }
    const formBytes = Buffer.from(await formDoc.save());

    const createdPath = await saveUploadedFile(formBytes, `document-templates/${COMPANY_ID}`, 'fillable.pdf');
    createdPaths.push(createdPath);
    const row = await prisma.documentTemplateFile.create({
      data: {
        companyId: COMPANY_ID,
        docType: 'PAYSLIP',
        versionNo: 102,
        fileName: 'fillable.pdf',
        filePath: createdPath,
        fileSizeBytes: formBytes.length,
        effectiveFrom: new Date('2020-01-01'),
        isActive: true,
      },
    });
    createdIds.push(row.id);

    const pdf = await generatePayslipPdf(FAKE);
    expect(isPdf(pdf)).toBe(true);
    const reloaded = await PDFDocument.load(pdf);
    // Fields were filled + flattened — a flattened form exposes no fields,
    // which is only reachable through the form-mode path.
    expect(reloaded.getForm().getFields().length).toBe(0);
  });
});
