import { redirect } from 'next/navigation';

// PT is computed inside payroll runs; its register/report lives under
// Reports > Statutory > Professional Tax.
export default function PayrollProcessingPtPage() {
  redirect('/reports/statutory/professional-tax');
}
