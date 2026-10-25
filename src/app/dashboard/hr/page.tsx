/**
 * Dashboard — HR Overview (one page)
 *
 * The essentials of the former HR child pages on one page; each former page
 * opens in full from "Full details". The old URLs redirect here.
 */

'use client';

import { DashboardPageShell, type DashboardDetail } from '@/components/dashboard/filters/DashboardPageShell';
import { HrOnePage } from '@/components/dashboard/onepage/HrOnePage';
import { HeadcountSection } from '@/components/dashboard/sections/hr/HeadcountSection';
import { AttendanceSection } from '@/components/dashboard/sections/hr/AttendanceSection';
import { LeaveSection } from '@/components/dashboard/sections/hr/LeaveSection';
import { AttritionSection } from '@/components/dashboard/sections/hr/AttritionSection';
import { FySummarySection } from '@/components/dashboard/sections/hr/FySummarySection';
import { PayrollStatusSection } from '@/components/dashboard/sections/hr/PayrollStatusSection';

const DETAILS: DashboardDetail[] = [
  { key: 'headcount', label: 'Headcount', description: 'Active employees by department, gender, type and designation.', Component: HeadcountSection },
  { key: 'attendance', label: 'Attendance', description: 'Daily attendance for the selected dates, with the per-employee breakdown.', Component: AttendanceSection },
  { key: 'leave', label: 'Leave', description: 'Leave applications in the selected dates, and balances per employee.', Component: LeaveSection },
  { key: 'attrition', label: 'Attrition', description: 'Exits and attrition rate over the last 12 months.', Component: AttritionSection },
  { key: 'fy', label: 'FY Summary', description: 'Seven measures month by month across the financial year.', Component: FySummarySection },
  { key: 'payroll-status', label: 'Payroll Status', description: 'Latest payroll run and recent runs.', Component: PayrollStatusSection },
];

export default function HrOverviewPage() {
  return (
    <DashboardPageShell
      title="HR Overview"
      description="Headcount, attendance, leave and exits for the selected dates — every card and chart opens its records."
      exportName="hr-overview"
      details={DETAILS}
    >
      {(filters) => <HrOnePage filters={filters} />}
    </DashboardPageShell>
  );
}
