import Link from 'next/link';
import { PageHeader, Button } from '@/components/ui';
import Icon from '@/components/layout/NavIcons';
import DashboardClient from '@/components/recruitment/DashboardClient';

/** Recruitment > Dashboard — where everyone stands, and how hiring is going. */
export default function RecruitmentDashboardPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Recruitment"
        title="Recruitment Dashboard"
        description="Where every candidate stands, and what needs doing next."
        actions={
          <Link href="/recruitment/job-postings">
            <Button variant="primary" leftIcon={<Icon name="employee" />}>Add Job Opening</Button>
          </Link>
        }
      />
      <DashboardClient />
    </div>
  );
}
