/**
 * Form settings on the built-in layouts (payslip, F&F, passes, incentive
 * register), the DRAFT mark on payslips from unapproved runs, IST pass times
 * and the old Appointment Templates conversion. No database: Prisma is
 * replaced by a stub that finds nothing.
 */

import { describe, expect, it, vi } from 'vitest';

// Every model query finds nothing → no uploaded designs, no branding rows.
vi.mock('@/lib/prisma', () => {
  const model = new Proxy({}, { get: () => async () => null });
  return { prisma: new Proxy({}, { get: (_t, key) => (key === '$transaction' ? async () => [] : model) }) };
});

import { formView, parseFormSettings, FORM_FIELDS, type FormSettings } from './form-settings';
import { convertLegacyBody } from './legacy-masters';
import { samplePayslip, sampleFnf, samplePass, sampleIncentiveRows } from './form-samples';
import { generatePayslipPdf } from '@/lib/payroll/payslip-pdf';
import { renderFnfStatementPdf } from '@/lib/fnf-statement';
import { generateGatePassPdf, generateVisitorPassPdf } from '@/lib/visitor-pdf';
import { generatePerformanceIncentivePdf } from '@/lib/performanceIncentivePdf';

async function pdfText(bytes: Uint8Array): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0, isEvalSupported: false }).promise;
  let out = '';
  for (let p = 1; p <= doc.numPages; p++) {
    const c = await (await doc.getPage(p)).getTextContent();
    out += c.items.map((i) => ('str' in i ? i.str : '')).join(' ') + '\n';
  }
  return out.replace(/\s+/g, ' ');
}

const settings = (s: Partial<FormSettings>): FormSettings => ({ title: '', note: '', footerNote: '', labels: {}, hidden: [], ...s });

describe('form settings', () => {
  it('cleans input and reads back labels, hidden rows and title', () => {
    const s = parseFormSettings({ title: '  Salary Slip ', labels: { 'Emp ID': 'Staff No', Name: 'Name', bad: 42 }, hidden: ['UAN No', 'UAN No', ''] });
    expect(s.title).toBe('Salary Slip');
    expect(s.labels).toEqual({ 'Emp ID': 'Staff No' });
    expect(s.hidden).toEqual(['UAN No']);
    const v = formView(s);
    expect(v.label('Emp ID')).toBe('Staff No');
    expect(v.label('Name')).toBe('Name');
    expect(v.shows('UAN No')).toBe(false);
    expect(v.title('PAYSLIP')).toBe('Salary Slip');
  });

  it('lists the labels of every form that has settings', () => {
    for (const key of ['PAYSLIP', 'FNF_STATEMENT', 'VISITOR_PASS', 'GATE_PASS', 'INCENTIVE_REGISTER']) {
      expect(FORM_FIELDS[key].length).toBeGreaterThan(5);
    }
  });
});

describe('payslip', () => {
  it('prints the renamed labels, title and note, and leaves hidden rows out', async () => {
    const pdf = await generatePayslipPdf(samplePayslip(), {
      settings: settings({ title: 'SALARY SLIP', labels: { 'Emp ID': 'Staff No' }, hidden: ['UAN No', 'Seal Of the Company'], note: 'Queries: payroll@example.com' }),
    });
    const text = await pdfText(pdf);
    expect(text).toContain('SALARY SLIP');
    expect(text).toContain('Staff No');
    expect(text).not.toContain('UAN No');
    expect(text).not.toContain('Seal Of the Company');
    expect(text).toContain('Queries: payroll@example.com');
    expect(text).not.toContain('DRAFT');
  });

  it('marks a payslip from a run that is not approved', async () => {
    const pdf = await generatePayslipPdf({ ...samplePayslip(), runStatus: 'CALCULATED' });
    expect(await pdfText(pdf)).toContain('DRAFT — payroll not approved (CALCULATED)');
    const ok = await generatePayslipPdf({ ...samplePayslip(), runStatus: 'LOCKED' });
    expect(await pdfText(ok)).not.toContain('DRAFT');
  });
});

describe('F&F statement', () => {
  it('renames the sign-off roles and hides optional rows', async () => {
    const pdf = await renderFnfStatementPdf(sampleFnf(), {
      settings: settings({ labels: { CEO: 'Managing Director', 'EXECUTIVE - HR': 'HR Officer' }, hidden: ['Bonus', 'Declaration'] }),
    });
    const text = await pdfText(pdf);
    expect(text).toContain('Managing Director');
    expect(text).toContain('HR Officer');
    expect(text).not.toContain('CEO');
    expect(text).not.toContain('Declaration');
    expect(text).toContain('Gratuity (Eligible)');
    expect(text).toContain('ESI');
  });
});

describe('passes', () => {
  it('prints gate times in India time and the company labels', async () => {
    const visitor = await pdfText(await generateVisitorPassPdf(samplePass(), { settings: settings({ labels: { 'To Meet': 'Host' }, hidden: ['Gadgets'] }) }));
    expect(visitor).toContain('Host:');
    expect(visitor).not.toContain('Gadgets');
    expect(visitor).toMatch(/10:00\s?(am|AM)/);
    const gate = await pdfText(await generateGatePassPdf(samplePass(), { settings: settings({ title: 'SECURITY GATE PASS', hidden: ['Email'] }) }));
    expect(gate).toContain('SECURITY GATE PASS');
    expect(gate).not.toContain('Email:');
    expect(gate).toContain('(E001)');
  });
});

describe('incentive register', () => {
  it('drops hidden columns and renames the rest', async () => {
    const pdf = await generatePerformanceIncentivePdf(sampleIncentiveRows(), { companyName: 'Sample Co', year: 2026, month: 9, scope: 'overall' }, {
      settings: settings({ hidden: ['Bank A/c No', 'Bank IFSC', 'Bank Name'], labels: { 'PMS NET': 'Net Incentive' } }),
    });
    const text = await pdfText(pdf);
    expect(text).toContain('Net Incentive');
    expect(text).not.toContain('Bank IFSC');
  });
});

describe('old Appointment Templates', () => {
  it('renames old placeholders to the editor names', () => {
    expect(convertLegacyBody('Dear {CandidateName},\n\nYou join as {Designation} on {{JoiningDate}}. Ref {AppointmentNo}.')).toBe(
      'Dear {{Employee Name}},\n\nYou join as {{Designation}} on {{Date of Joining}}. Ref {{Reference No}}.',
    );
  });
});
