'use client';

import StatutoryRegisterPage from '@/components/payroll/StatutoryRegisterPage';

export default function StatutoryESIReportPage() {
  return <StatutoryRegisterPage type="esi" title="ESI" hasEmployerShare={true} />;
}
