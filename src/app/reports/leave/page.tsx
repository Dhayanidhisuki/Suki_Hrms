import { redirect } from 'next/navigation';

// The detailed Leave Report (applications + balances + exports) is the single
// Reports > Attendance leave page — this leaf redirects there.
export default function LeaveReportPage() {
  redirect('/reports/attendance/leave-summary');
}
