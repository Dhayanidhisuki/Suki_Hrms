/**
 * Payroll > Outputs > Bank Transfer File — the salary bank file of an approved
 * payroll run, in the format of a Bank File Template (Masters > Statutory).
 */

'use client';

import { PageHeader } from '@/components/ui';
import BankFileGenerator from '@/components/payroll/BankFileGenerator';

export default function BankTransferPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Payroll · Outputs"
        title="Bank Transfer File"
        description="Generate the salary credit file for an approved payroll run, in the format your bank template defines."
      />
      <BankFileGenerator />
    </div>
  );
}
