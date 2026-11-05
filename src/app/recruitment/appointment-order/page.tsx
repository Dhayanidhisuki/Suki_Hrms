import { redirect } from 'next/navigation';

/** Folded into Selection & Joining — keep old links working. */
export default function Page() {
  redirect('/recruitment/offer-joining?tab=joining-letter');
}
