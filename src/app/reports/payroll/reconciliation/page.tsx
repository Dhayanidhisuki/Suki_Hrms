import { redirect } from 'next/navigation';

// Salary reconciliation lives under Payroll > Outputs.
export default function Page() {
  redirect('/payroll/outputs/reconciliation');
}
