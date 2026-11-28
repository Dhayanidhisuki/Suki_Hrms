import { redirect } from 'next/navigation';

/** Comp-Off Policy moved into Leave Policy (2026-11-27) — old links land on the Comp-Off leave type there. */
export default function CompOffPolicyMoved() {
  redirect('/masters/leave-masters?type=COMPOFF');
}
