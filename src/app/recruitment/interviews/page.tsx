'use client';

import { Suspense } from 'react';
import { redirect, useSearchParams } from 'next/navigation';
import RecruitmentTabs from '@/components/recruitment/RecruitmentTabs';
import { INTERVIEW_TABS, RECRUITMENT_PATHS, findRecruitmentTab } from '@/components/recruitment/tabDefs';
import SchedulingTab from '@/components/recruitment/SchedulingTab';
import MyInterviewsTab from '@/components/recruitment/MyInterviewsTab';
import EvaluationTab from '@/components/recruitment/EvaluationTab';

/**
 * Recruitment > Interviews — scheduling, the interviewer's own queue and
 * evaluation scorecards. Tab from ?tab=.
 */
function InterviewsPageContent() {
  const searchParams = useSearchParams();
  const tab = searchParams.get('tab') ?? '';

  // Document verification moved to Selection & Joining; keep old links working.
  if (tab === 'verification') {
    const candidateId = searchParams.get('candidateId');
    redirect(`${RECRUITMENT_PATHS.offerJoining}?tab=documents${candidateId ? `&candidateId=${candidateId}` : ''}`);
  }

  const activeTab = findRecruitmentTab(INTERVIEW_TABS, tab).key;

  const contentMap: Record<string, React.ReactNode> = {
    scheduling: <SchedulingTab />,
    'my-interviews': <MyInterviewsTab />,
    evaluation: <EvaluationTab />,
  };

  return (
    <RecruitmentTabs
      title="Interviews"
      subtitle="Schedule interviews, see the ones assigned to you, and record results."
      basePath={RECRUITMENT_PATHS.interviews}
      tabs={INTERVIEW_TABS}
      initialTab={activeTab}
      contentMap={contentMap}
    />
  );
}

export default function InterviewsPage() {
  return (
    <Suspense fallback={null}>
      <InterviewsPageContent />
    </Suspense>
  );
}
