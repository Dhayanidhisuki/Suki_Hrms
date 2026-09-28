'use client';

import StatutoryRegisterPage from '@/components/payroll/StatutoryRegisterPage';

export default function PayrollStatutoryTDSPage() {
  return <StatutoryRegisterPage type="tds" title="TDS" hasEmployerShare={false} />;
}
