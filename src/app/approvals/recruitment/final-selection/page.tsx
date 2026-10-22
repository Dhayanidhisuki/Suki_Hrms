/**
 * Final Selection Approval — salary + offer approval for a selected candidate
 * (BRD §4.13). The proposal runs through the Recruitment Approval Matrix
 * (process "Selection") level by level; when the last level approves it
 * becomes "Pending Offer" and the offer letter can be generated.
 */

'use client';

import ApprovalQueue from '@/components/recruitment/ApprovalQueue';

export default function FinalSelectionApprovalPage() {
  return (
    <ApprovalQueue
      type="Selection"
      title="Final Selection Approval"
      description="Salary and offer proposals waiting for your approval. Each proposal moves through the levels set in the Recruitment Approval Matrix."
      noun="Selection"
      emptyMessage="No final selection proposals are waiting for your approval."
    />
  );
}
