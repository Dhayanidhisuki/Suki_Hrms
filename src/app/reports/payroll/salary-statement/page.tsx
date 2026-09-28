import { redirect } from 'next/navigation';

// Salary Statement = the detailed payroll register for the run.
export default function Page() {
  redirect('/reports/payroll/detail');
}
