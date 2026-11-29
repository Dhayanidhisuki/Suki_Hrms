import { redirect } from 'next/navigation';

// My Attendance is now a tab of the ESS dashboard; kept so old links,
// bookmarks and the Services tile still resolve.
export default function Page() {
  redirect('/ess/dashboard?tab=attendance');
}
