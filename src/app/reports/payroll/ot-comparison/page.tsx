import { redirect } from 'next/navigation';

// OT Justification Comparison (day-grid + OT hours) is the canonical report.
export default function Page() {
  redirect('/reports/attendance/ot-justification');
}
