import { redirect } from 'next/navigation';

// OT processing = the manager/HR OT approval + settlement queue.
export default function Page() {
  redirect('/approvals/workforce/overtime');
}
