'use client';

import LifecycleApprovalPage from '@/components/approvals/LifecycleApprovalPage';

export default function DesignationChangeApprovalsPage() {
  return (
    <LifecycleApprovalPage
      requestTypeCode="EMP_DESIGNATION_CHANGE"
      title="Designation Change"
      description="Pending designation-change requests — approving applies the change to the employee's job record."
    />
  );
}
