import { redirect } from 'next/navigation';

// OT Comparison is the second tab of the OT Justification page.
export default function Page() {
  redirect('/reports/attendance/ot-justification?tab=comparison');
}
