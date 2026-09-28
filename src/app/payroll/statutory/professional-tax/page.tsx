import { redirect } from 'next/navigation';

// Professional Tax register lives under Reports > Statutory (half-year view).
export default function PayrollStatutoryPtPage() {
  redirect('/reports/statutory/professional-tax');
}
