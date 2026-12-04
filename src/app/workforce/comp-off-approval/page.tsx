'use client';

// Comp-Off Approval menu entry. Own path so the sidebar highlights this item,
// not the Comp-off Request one (highlighting matches on path only).
//
// 2026-12-04 (Suki): weekly-off / holiday work of staff who are not
// OT-eligible is approved here first — it earns comp-off only, never OT, so it
// no longer sits in OT Approval. Below it, the same screen as Comp-off
// Request: HR sees every employee's claim and approves or rejects it.
import { OtApprovalScreen } from '@/app/approvals/workforce/overtime/OtApprovalScreen';
import CompOffRequestPage from '../comp-off-request/page';

export default function CompOffApprovalPage() {
  return (
    <div className="space-y-8">
      <OtApprovalScreen kind="compoff" />
      <CompOffRequestPage />
    </div>
  );
}
