import { redirect } from 'next/navigation';

// Increment approvals = salary-revision queue (Payroll > Approvals).
export default function IncrementApprovalsPage() {
  redirect('/approvals/payroll/salary-revision');
}
