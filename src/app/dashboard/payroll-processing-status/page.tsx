import { redirect } from 'next/navigation';

/** Folded into Payroll Overview — kept so old links and bookmarks still land on the right section. */
export default function Page() {
  redirect('/dashboard/payroll?section=processing');
}
