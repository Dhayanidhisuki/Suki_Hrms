import { PageHeader } from '@/components/ui';
import DashboardClient from '@/components/recruitment/DashboardClient';

/**
 * Recruitment > Dashboard — BRD §5.1, §10.5.
 * Real pipeline counts + velocity metrics from the candidate data.
 */
export default function RecruitmentDashboardPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Recruitment"
        title="Recruitment Dashboard"
        description="Pipeline visibility and hiring velocity metrics (BRD §5.1, §10.5)."
      />
      <DashboardClient />
    </div>
  );
}
