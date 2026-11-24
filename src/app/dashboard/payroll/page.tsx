/**
 * Dashboard — Payroll Overview (one page)
 *
 * The essentials of the former Payroll child pages on one page; each former
 * page opens in full from "Full details". The old URLs redirect here.
 */

'use client';

import { DashboardPageShell, type DashboardDetail } from '@/components/dashboard/filters/DashboardPageShell';
import { PayrollOnePage } from '@/components/dashboard/onepage/PayrollOnePage';
import { ProcessingStatusSection } from '@/components/dashboard/sections/payroll/ProcessingStatusSection';
import { SalaryCostSection } from '@/components/dashboard/sections/payroll/SalaryCostSection';
import { SalaryBiSection } from '@/components/dashboard/sections/payroll/SalaryBiSection';
import { StatutorySection } from '@/components/dashboard/sections/payroll/StatutorySection';
import { PendingSalarySection } from '@/components/dashboard/sections/payroll/PendingSalarySection';
import { PerDaySalarySection } from '@/components/dashboard/sections/payroll/PerDaySalarySection';

const DETAILS: DashboardDetail[] = [
  { key: 'processing', label: 'Processing Status', description: 'Every payroll run and where it is in the workflow.', Component: ProcessingStatusSection },
  { key: 'cost', label: 'Salary Cost', description: 'Earnings, net pay, overtime and employer contributions.', Component: SalaryCostSection },
  { key: 'bi', label: 'Salary BI', description: 'Department, band and employee breakdown of salary.', Component: SalaryBiSection },
  { key: 'statutory', label: 'Statutory', description: 'PF, ESI, PT, TDS and LWF — employee and employer shares.', Component: StatutorySection },
  { key: 'pending', label: 'Pending Salary', description: 'Employees on hold, why, and the fix that clears them.', Component: PendingSalarySection },
];

export default function PayrollOverviewPage() {
  return (
    <DashboardPageShell
      title="Payroll Overview"
      description="Payroll cost, statutory dues and holds for the runs in the selected dates — every card and chart opens its records."
      exportName="payroll-overview"
      details={DETAILS}
    >
      {(filters) => (
        <div className="space-y-6">
          <PayrollOnePage filters={filters} />
          <PerDaySalarySection filters={filters} />
        </div>
      )}
    </DashboardPageShell>
  );
}
