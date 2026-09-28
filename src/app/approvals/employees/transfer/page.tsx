'use client';

import LifecycleApprovalPage from '@/components/approvals/LifecycleApprovalPage';

export default function TransferApprovalsPage() {
  return (
    <LifecycleApprovalPage
      requestTypeCode="EMP_TRANSFER"
      title="Transfer"
      description="Pending transfer requests — approving applies the change to the employee's job record."
    />
  );
}
