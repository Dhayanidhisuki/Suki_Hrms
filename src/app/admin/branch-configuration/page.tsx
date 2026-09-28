import { redirect } from 'next/navigation';

// Branch configuration = the Units master (Masters > Org).
export default function BranchConfigurationPage() {
  redirect('/masters/units');
}
