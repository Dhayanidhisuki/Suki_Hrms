'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import RecruitmentTabs from '@/components/recruitment/RecruitmentTabs';
import { APPLICANT_TABS, APPLICANT_TAB_ALIASES, RECRUITMENT_PATHS, findRecruitmentTab } from '@/components/recruitment/tabDefs';
import PipelineTab from '@/components/recruitment/PipelineTab';
import Candidate360Tab from '@/components/recruitment/Candidate360Tab';
import CallInterviewTab from '@/components/recruitment/CallInterviewTab';
import FollowUpsTab from '@/components/recruitment/FollowUpsTab';
import LegacyApplicantsTab from '@/components/recruitment/LegacyApplicantsTab';

/**
 * Recruitment > Applicants — the candidate pipeline, screening calls, follow-ups
 * and the single-candidate view. Tab from ?tab=; the grid hands off with ?candidateId=.
 */
function ApplicantsPageContent() {
  const searchParams = useSearchParams();
  const tab = searchParams.get('tab') ?? '';
  const activeTab = findRecruitmentTab(APPLICANT_TABS, APPLICANT_TAB_ALIASES[tab] ?? tab).key;

  const contentMap: Record<string, React.ReactNode> = {
    overview: <PipelineTab />,
    screening: <CallInterviewTab />,
    'follow-ups': <FollowUpsTab />,
    register: <LegacyApplicantsTab />,
    'candidate-360': <Candidate360Tab />,
  };

  return (
    <RecruitmentTabs
      title="Applicants"
      subtitle="Every candidate, the stage they are at, and the one next step."
      basePath={RECRUITMENT_PATHS.applicants}
      tabs={APPLICANT_TABS}
      initialTab={activeTab}
      contentMap={contentMap}
    />
  );
}

export default function ApplicantsPage() {
  return (
    <Suspense fallback={null}>
      <ApplicantsPageContent />
    </Suspense>
  );
}
