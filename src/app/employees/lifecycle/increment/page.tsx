import { redirect } from 'next/navigation';

// Increments are Salary Revision Requests — the initiation screen lives in
// Payroll > Processing > Salary Revision.
export default function IncrementLifecyclePage() {
  redirect('/payroll/processing/revision');
}
