/**
 * Interview Result Override Approval — an interviewer's recommendation differs
 * from the calculated Pass/Fail, so the candidate waits here for a decision.
 */

'use client';

import ApprovalQueue from '@/components/recruitment/ApprovalQueue';

export default function InterviewOverrideApprovalPage() {
  return (
    <ApprovalQueue
      type="InterviewOverride"
      title="Interview Result Override"
      description="Interviewers who recommended something different from the calculated score result. Approve to apply their recommendation; reject to keep the calculated result."
      noun="Override"
      emptyMessage="No interview-result overrides are waiting for your approval."
    />
  );
}
