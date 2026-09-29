import { redirect } from 'next/navigation';

// Bank Statement (bank-wise salary credit letters) is the canonical report.
export default function Page() {
  redirect('/reports/payroll/bank-letters');
}
