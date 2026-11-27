import { redirect } from 'next/navigation';

/** Moved into Recruitment Setup — keep old links working. */
export default function Page() {
  redirect('/recruitment/setup?tab=sourcing-sla');
}
