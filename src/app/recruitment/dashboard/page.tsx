import Link from 'next/link';
import { PageHeader, Button } from '@/components/ui';
import Icon from '@/components/layout/NavIcons';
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
        actions={
          <Link href="/recruitment/job-postings">
            <Button variant="primary" leftIcon={<Icon name="employee" />}>Post Job</Button>
          </Link>
        }
      />
      <DashboardClient />
    </div>
  );
}
