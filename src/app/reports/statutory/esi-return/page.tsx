'use client';

import { Alert } from '@/components/ui';
import StatutoryRegisterPage from '@/components/payroll/StatutoryRegisterPage';

export default function EsiReturnReportPage() {
  return (
    <div className="space-y-4">
      <Alert tone="info">
        This shows the ESI register for the run. The official ESI e-return
        file format is pending the statutory format spec.
      </Alert>
      <StatutoryRegisterPage type="esi" title="ESI Return" hasEmployerShare={true} />
    </div>
  );
}
