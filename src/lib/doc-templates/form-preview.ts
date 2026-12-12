/**
 * A form drawn with sample data for the settings screen's preview: the
 * company's branding and the draft settings, exactly as the real generator
 * draws it. When the company has an "own designed PDF" active for the form,
 * the generator fills that design instead (that is what really prints).
 */

import { loadCompanyProfile } from '@/lib/company-profile';
import type { FormSettings } from './form-settings';
import {
  sampleBankLetter, sampleCtcBreakup, sampleFnf, sampleIncentiveRows, sampleNoDue, samplePass, samplePayslip, sampleTrainingCertificate, type SampleCompany,
} from './form-samples';

export async function renderFormPreview(companyId: number, docType: string, settings: FormSettings): Promise<Uint8Array | null> {
  const profile = await loadCompanyProfile(companyId);
  const c: SampleCompany = {
    companyId,
    companyName: profile?.name ?? 'Company',
    companyAddress: profile?.address ?? '',
    companyPhone: profile?.phone,
    companyEmail: profile?.email,
  };
  switch (docType) {
    case 'PAYSLIP': {
      const { generatePayslipPdf } = await import('@/lib/payroll/payslip-pdf');
      return generatePayslipPdf(samplePayslip(c), { settings });
    }
    case 'FNF_STATEMENT': {
      const { renderFnfStatementPdf } = await import('@/lib/fnf-statement');
      return renderFnfStatementPdf(sampleFnf(c), { settings });
    }
    case 'NO_DUE_FORM': {
      const { generateNoDueFormPdf } = await import('@/lib/fnf/no-due-pdf');
      return generateNoDueFormPdf(sampleNoDue(c), { settings });
    }
    case 'BANK_LETTER': {
      const { generateBankLetterPdf } = await import('@/lib/payroll/bank-letter-pdf');
      return generateBankLetterPdf(sampleBankLetter(c), { settings });
    }
    case 'CTC_BREAKUP': {
      const { generateCtcBreakupPdf } = await import('@/lib/payroll/ctc-breakup-pdf');
      return generateCtcBreakupPdf(sampleCtcBreakup(c), { settings });
    }
    case 'VISITOR_PASS': {
      const { generateVisitorPassPdf } = await import('@/lib/visitor-pdf');
      return generateVisitorPassPdf(samplePass(c), { settings });
    }
    case 'GATE_PASS': {
      const { generateGatePassPdf } = await import('@/lib/visitor-pdf');
      return generateGatePassPdf(samplePass(c), { settings });
    }
    case 'INCENTIVE_REGISTER': {
      const { generatePerformanceIncentivePdf } = await import('@/lib/performanceIncentivePdf');
      return generatePerformanceIncentivePdf(sampleIncentiveRows(), { companyName: c.companyName, year: 2026, month: 9, scope: 'overall', companyId }, { settings });
    }
    case 'TRAINING_CERTIFICATE': {
      const { generateCertificatePdf } = await import('@/lib/learning/certificatePdf');
      const { certificateSetting, certificateTemplateFor } = await import('@/lib/learning/certificateConfig');
      const [template, setup] = await Promise.all([certificateTemplateFor(companyId, null), certificateSetting(companyId)]);
      return generateCertificatePdf({ ...sampleTrainingCertificate(c), template, setup, useDocumentTemplate: true, formSettings: settings });
    }
    default:
      return null;
  }
}
