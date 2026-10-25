import { redirect } from 'next/navigation';

/** Folded into HR Overview — kept so old links and bookmarks still land on the right section. */
export default function Page() {
  redirect('/dashboard/hr?section=payroll-status');
}
