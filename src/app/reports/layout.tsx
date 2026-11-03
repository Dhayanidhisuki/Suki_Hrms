'use client';

import { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import ReportColumnPicker from '@/components/ui/ReportColumnPicker';
import { ReportHideScope } from '@/components/ui/HiddenPanels';

/**
 * Every report gets the dashboard's per-card "−": KPI tiles, chart cards and
 * donut cards can be hidden and are restored from the Hidden tray. Scoped per
 * report page so the same card title on two reports stays independent.
 */
export default function ReportsLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <ReportColumnPicker>
      <ReportHideScope scope={`report ${pathname}`}>{children}</ReportHideScope>
    </ReportColumnPicker>
  );
}
