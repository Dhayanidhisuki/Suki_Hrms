import { redirect } from 'next/navigation';

// Bank statement = the salary-to-bank disbursal list.
export default function Page() {
  redirect('/reports/finance/salary-to-bank');
}
