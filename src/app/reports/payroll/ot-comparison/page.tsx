import { redirect } from 'next/navigation';

// OT comparison = the source vs computed/payable OT report.
export default function Page() {
  redirect('/reports/payroll/ot');
}
