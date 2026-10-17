'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import RecruitmentTabs from '@/components/recruitment/RecruitmentTabs';
import { APPLICANT_TABS, RECRUITMENT_PATHS, findRecruitmentTab } from '@/components/recruitment/tabDefs';
import PipelineTab from '@/components/recruitment/PipelineTab';
import NewApplicantTab from '@/components/recruitment/NewApplicantTab';
import Candidate360Tab from '@/components/recruitment/Candidate360Tab';
import CallInterviewTab from '@/components/recruitment/CallInterviewTab';
import LegacyApplicantsTab from '@/components/recruitment/LegacyApplicantsTab';

/**
 * Recruitment > Applicants — the candidate pipeline as tabs (BRD §16.4):
 * stage-wise grid with next-step actions, registration, Candidate 360° and
 * call screening. The pre-pipeline applicant register stays reachable as the
 * last tab. Tab from ?tab=; the grid hands off with ?candidateId=.
 */
function ApplicantsPageContent() {
  const searchParams = useSearchParams();
  const tab = searchParams.get('tab') ?? '';
  const activeTab = findRecruitmentTab(APPLICANT_TABS, tab).key;

  const contentMap: Record<string, React.ReactNode> = {
    pipeline: <PipelineTab />,
    'new-applicant': <NewApplicantTab />,
    'candidate-360': <Candidate360Tab />,
    'call-interview': <CallInterviewTab />,
    'applicant-list': <LegacyApplicantsTab />,
  };

  return (
    <RecruitmentTabs
      title="Applicants"
      subtitle="Stage-wise pipeline with the next step for every candidate, registration, Candidate 360° and call screening."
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
