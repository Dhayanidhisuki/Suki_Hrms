import { redirect } from 'next/navigation';

/** Leave Encashment Config moved into Leave Policy › Cash (2026-11-27) — old links land there. */
export default function LeaveEncashmentConfigMoved() {
  redirect('/masters/leave-masters?step=5');
}
