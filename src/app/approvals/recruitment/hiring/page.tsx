/**
 * Hiring Approval — Manpower Requisitions awaiting approval (BRD §2/§3).
 * Each requisition moves through the levels set in the Recruitment Approval
 * Matrix; once the last level approves, HR can create the Job Opening.
 */

'use client';

import ApprovalQueue from '@/components/recruitment/ApprovalQueue';

export default function HiringApprovalPage() {
  return (
    <ApprovalQueue
      type="Requisition"
      title="Hiring Approval"
      description="Manpower requisitions waiting for your approval. An approved requisition can be turned into a job opening."
      noun="Requisition"
      emptyMessage="No manpower requisitions are waiting for your approval."
    />
  );
}
