import { redirect } from 'next/navigation';

// Headcount lives under Reports > Headcount (join/department/age splits).
export default function FinanceHeadcountPage() {
  redirect('/reports/headcount');
}
