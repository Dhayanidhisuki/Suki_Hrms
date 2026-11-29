/**
 * Employee Self Service — My Interviews.
 *
 * The screen for an employee who has been assigned as an interviewer
 * (Recruitment → Interviews → My Interviews / Evaluation, for logins without
 * HR permission). The list and the scorecard come from the same recruitment
 * APIs; for a login without HR permission the server shows only interviews
 * assigned to the signed-in employee, and only that interviewer can submit.
 */

'use client';

import { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button, PageHeader } from '@/components/ui';
import MyInterviewsTab from '@/components/recruitment/MyInterviewsTab';
import EvaluationTab from '@/components/recruitment/EvaluationTab';

const evaluateHref = (id: number) => `/ess/my-interviews?scheduleId=${id}`;

function MyInterviewsContent() {
  const router = useRouter();
  const scheduleId = useSearchParams().get('scheduleId');

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Self Service"
        title="My Interviews"
        description="Interviews assigned to you. After the interview, open it and submit your evaluation."
        actions={scheduleId ? <Button type="button" onClick={() => router.push('/ess/my-interviews')}>← Back to my interviews</Button> : undefined}
      />
      {scheduleId ? <EvaluationTab /> : <MyInterviewsTab evaluateHref={evaluateHref} />}
    </div>
  );
}

export default function MyInterviewsPage() {
  return (
    <Suspense fallback={null}>
      <MyInterviewsContent />
    </Suspense>
  );
}
