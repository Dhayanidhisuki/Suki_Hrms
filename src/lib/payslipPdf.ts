/**
 * Payslip PDF for the Payslip report and ESS "My Payslips" download.
 *
 * Thin adapter: the KUN layout ("PAYSLIP/TIME CARD AS PER RULE 103-B",
 * Actual|Earnings dual columns, Leave In Credit, Form 25B footer) is
 * rendered by src/lib/payroll/payslip-pdf.ts — the same renderer the
 * Document Module archives — so the downloaded PDF and the filed PDF are
 * always identical.
 */

import type { PayslipData } from './payslipReport';
import { generatePayslipPdf as renderKunPayslip, renderDataFromReport } from './payroll/payslip-pdf';

export async function generatePayslipPdf(data: PayslipData): Promise<Uint8Array> {
  return renderKunPayslip(renderDataFromReport(data));
}
