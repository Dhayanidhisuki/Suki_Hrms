'use client';

// Approvals › Overtime — real overtime only. Weekly-off / holiday work of staff
// who are not OT-eligible is approved on Approvals › Comp-Off instead
// (/workforce/comp-off-approval), never as OT.
import { OtApprovalScreen } from './OtApprovalScreen';

export default function OvertimeApprovalPage() {
  return <OtApprovalScreen kind="ot" />;
}
