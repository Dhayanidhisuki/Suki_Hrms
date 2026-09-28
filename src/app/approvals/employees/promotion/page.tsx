'use client';

import LifecycleApprovalPage from '@/components/approvals/LifecycleApprovalPage';

export default function PromotionApprovalsPage() {
  return (
    <LifecycleApprovalPage
      requestTypeCode="EMP_PROMOTION"
      title="Promotion"
      description="Pending promotion requests — approving applies the change to the employee's job record."
    />
  );
}
