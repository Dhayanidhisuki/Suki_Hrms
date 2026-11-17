'use client';

import { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import ReportColumnPicker from '@/components/ui/ReportColumnPicker';
import { ReportHideScope } from '@/components/ui/HiddenPanels';
import { RichTables } from '@/components/ui/RichTables';
import { ReportEmployeeLinks } from '@/components/ui/ReportEmployeeLinks';
import ReportTabStrip from '@/components/reports/ReportTabStrip';

/**
 * Every report gets the dashboard's per-card "−": KPI tiles, chart cards and
 * donut cards can be hidden and are restored from the Hidden tray. Scoped per
 * report page so the same card title on two reports stays independent.
 */
export default function ReportsLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <ReportColumnPicker>
      {/* Every report table: badges by column type, striped rows, search highlight. */}
      <RichTables>
        {/* Employee / Emp ID cells open the employee's page that fits the report. */}
        <ReportEmployeeLinks>
          {/* Combined reports (Payroll > OT, Salary, …): buttons to the reports inside. */}
          <ReportTabStrip />
          <ReportHideScope scope={`report ${pathname}`}>{children}</ReportHideScope>
        </ReportEmployeeLinks>
      </RichTables>
    </ReportColumnPicker>
  );
}
