import { redirect } from 'next/navigation';

/** Stages are fixed by the flow, so there is nothing to manage here — keep old links working. */
export default function Page() {
  redirect('/masters/sla-config');
}
