import { Suspense } from 'react';
import { TableSkeleton } from '@/components/ui';
import RecruitmentSetup from '@/components/recruitment/setup/RecruitmentSetup';

/**
 * Recruitment Setup — SLA & sourcing, interview rounds and joining documents
 * on one page. Tabs deep-link with ?tab=sourcing-sla | interview | documents.
 */
export default function Page() {
  // useSearchParams (the tab) needs a Suspense boundary.
  return (
    <Suspense fallback={<TableSkeleton rows={6} />}>
      <RecruitmentSetup />
    </Suspense>
  );
}
