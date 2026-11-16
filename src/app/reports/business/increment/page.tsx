'use client';

import SalaryRevisionReportPage from '@/components/reports/SalaryRevisionReportPage';
import IncrementKunSection from '@/components/reports/IncrementKunSection';

export default function IncrementReportPage() {
  return (
    <div className="space-y-6">
      <SalaryRevisionReportPage eyebrow="Reports · Business" title="Increment Report" description="Increments proposed through the salary-revision flow, with their arrear and status." periodBadge="range" />
      <IncrementKunSection />
    </div>
  );
}
