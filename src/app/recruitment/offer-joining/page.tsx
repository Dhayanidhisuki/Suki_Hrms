'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import RecruitmentTabs from '@/components/recruitment/RecruitmentTabs';
import { JOINING_FORMS, OFFER_JOINING_TABS, OFFER_JOINING_TAB_ALIASES, RECRUITMENT_PATHS, findRecruitmentTab } from '@/components/recruitment/tabDefs';
import DocVerificationTab from '@/components/recruitment/DocVerificationTab';
import FinalSelectionTab from '@/components/recruitment/FinalSelectionTab';
import OfferLetterTab from '@/components/recruitment/OfferLetterTab';
import AppointmentTab from '@/components/recruitment/AppointmentTab';
import JoiningTab from '@/components/recruitment/JoiningTab';
import JoiningFormsPanel from '@/components/recruitment/JoiningFormsPanel';

/**
 * Recruitment > Selection & Joining — everything after the interviews, in order:
 * documents, final selection, offer letter, joining letter, joining.
 * Tab from ?tab= and ?sub=.
 */
function OfferJoiningPageContent() {
  const searchParams = useSearchParams();
  const tab = searchParams.get('tab') ?? '';
  const sub = searchParams.get('sub') ?? '';
  const activeTab = findRecruitmentTab(OFFER_JOINING_TABS, OFFER_JOINING_TAB_ALIASES[tab] ?? tab).key;

  // Old links use one ?sub= per form; those forms now live together under Joining Forms.
  const oldForm = JOINING_FORMS.find((f) => f.key === sub)?.key;
  const activeSub = oldForm || sub === 'forms' ? 'forms' : 'progress';

  const contentMap: Record<string, React.ReactNode> = {
    documents: <DocVerificationTab />,
    selection: <FinalSelectionTab />,
    offer: <OfferLetterTab />,
    'joining-letter': <AppointmentTab />,
    joining: <JoiningTab />,
  };

  const joiningSubMap: Record<string, React.ReactNode> = {
    progress: <JoiningTab />,
    forms: <JoiningFormsPanel initialForm={oldForm ?? searchParams.get('form') ?? undefined} />,
  };

  return (
    <RecruitmentTabs
      title="Selection & Joining"
      subtitle="Documents, final selection, offer letter, joining letter and joining, in that order."
      basePath={RECRUITMENT_PATHS.offerJoining}
      tabs={OFFER_JOINING_TABS}
      initialTab={activeTab}
      initialSub={activeTab === 'joining' ? activeSub : undefined}
      contentMap={contentMap}
      subContentMap={joiningSubMap}
    />
  );
}

export default function OfferJoiningPage() {
  return (
    <Suspense fallback={null}>
      <OfferJoiningPageContent />
    </Suspense>
  );
}
