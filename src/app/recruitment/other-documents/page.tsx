import { redirect } from 'next/navigation';

/** Folded into Selection & Joining > Joining sub-tab — keep old links working. */
export default function Page() {
  redirect('/recruitment/offer-joining?tab=joining&sub=other-documents');
}
